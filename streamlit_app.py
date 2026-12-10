from __future__ import annotations

import csv
import io
import re
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

import requests
import streamlit as st


st.set_page_config(page_title="ReachInbox Scheduler", page_icon="✉️", layout="wide")

API_BASE_URL = str(st.secrets.get("API_BASE_URL", "")).rstrip("/")
EMAIL_PATTERN = re.compile(r"^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$", re.I)
PAGE_SIZE = 15


def api_request(
    session: requests.Session,
    method: str,
    path: str,
    **kwargs: Any,
) -> Any:
    response = session.request(
        method,
        f"{API_BASE_URL}{path}",
        timeout=30,
        **kwargs,
    )
    if not response.ok:
        try:
            data = response.json()
            message = data.get("error", response.reason)
        except ValueError:
            message = response.reason
        raise RuntimeError(f"API request failed ({response.status_code}): {message}")
    if response.status_code == 204:
        return None
    return response.json()


def extract_emails(content: str) -> tuple[list[str], int]:
    found: list[str] = []
    seen: set[str] = set()
    duplicates = 0
    try:
        rows = csv.reader(io.StringIO(content))
        candidates = [cell.strip() for row in rows for cell in row]
    except csv.Error:
        candidates = content.split()

    for candidate in candidates:
        for match in re.findall(r"[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}", candidate, re.I):
            email = match.strip().lower()
            if not EMAIL_PATTERN.fullmatch(email):
                continue
            if email in seen:
                duplicates += 1
                continue
            seen.add(email)
            found.append(email)
    return found, duplicates


def show_login() -> None:
    st.title("✉️ ReachInbox Scheduler")
    st.write("Schedule and track outreach campaigns.")
    if not API_BASE_URL:
        st.error("Set `API_BASE_URL` in Streamlit app secrets to the deployed backend URL.")
        st.stop()
    if not st.user.is_logged_in:
        st.info("Sign in with the Google account authorized for this scheduler.")
        if st.button("Continue with Google", type="primary"):
            st.login()
        st.stop()

    try:
        id_token = st.user.tokens["id"]
    except (AttributeError, KeyError, TypeError):
        st.error('Enable `expose_tokens = ["id"]` in the Streamlit `[auth]` secrets.')
        st.stop()

    session = requests.Session()
    try:
        result = api_request(session, "POST", "/api/auth/streamlit", json={"idToken": id_token})
    except (requests.RequestException, RuntimeError) as error:
        st.error(f"Could not authenticate with the scheduler API: {error}")
        st.stop()

    st.session_state["api_session"] = session
    st.session_state["current_user"] = result["user"]
    st.rerun()


if not API_BASE_URL:
    st.title("✉️ ReachInbox Scheduler")
    st.error("Configure `API_BASE_URL` in Streamlit app secrets before starting.")
    st.stop()

if not st.user.is_logged_in:
    show_login()

session = st.session_state.get("api_session")
if session is None:
    show_login()
    st.stop()

user = st.session_state.get("current_user", {})
st.session_state.setdefault("schedule_idempotency_key", str(uuid4()))
st.title("Campaigns")
st.caption(f"Signed in as {user.get('name', user.get('email', ''))}")

with st.sidebar:
    st.subheader("Account")
    st.write(user.get("email", ""))
    if st.button("Log out", use_container_width=True):
        try:
            api_request(session, "POST", "/api/auth/logout")
        except (requests.RequestException, RuntimeError) as error:
            st.warning(f"Could not invalidate the API session: {error}")
        st.session_state.pop("api_session", None)
        st.session_state.pop("current_user", None)
        st.logout()

notice = st.query_params.get("slack")
if notice == "connected":
    st.success("Slack connected.")
    st.query_params.clear()
elif notice == "error":
    st.error("Slack connection failed.")
    st.query_params.clear()

try:
    stats = api_request(session, "GET", "/api/emails/stats")
    senders_info = api_request(session, "GET", "/api/emails/senders")
except (requests.RequestException, RuntimeError) as error:
    st.error(f"Could not load dashboard data: {error}")
    st.stop()

metric_columns = st.columns(4)
for column, label, value in zip(
    metric_columns,
    ("Scheduled", "Processing", "Sent", "Failed"),
    (stats["scheduled"], stats["processing"], stats["sent"], stats["failed"]),
):
    column.metric(label, value)

with st.expander("Compose new email", expanded=False):
    with st.form("compose_email", clear_on_submit=True):
        subject = st.text_input("Subject")
        body = st.text_area("Body")
        uploaded = st.file_uploader("Lead list (CSV or text)", type=["csv", "txt"])
        start_at = st.datetime_input("Start time", value=datetime.now())
        first, second = st.columns(2)
        delay_seconds = first.number_input("Delay between emails (seconds)", min_value=0.0, value=2.0, step=1.0)
        hourly_limit = second.number_input(
            "Hourly limit per sender",
            min_value=1,
            value=int(senders_info["maxEmailsPerHourPerSender"]),
            step=1,
        )
        submit = st.form_submit_button("Schedule campaign", type="primary")

    if uploaded is not None:
        recipients, duplicate_count = extract_emails(uploaded.getvalue().decode("utf-8-sig", errors="replace"))
        st.caption(f"{len(recipients)} valid unique email addresses detected; {duplicate_count} duplicates ignored.")
    else:
        recipients = []

    if submit:
        if not subject.strip() or not body.strip() or not recipients:
            st.error("Subject, body, and at least one valid recipient are required.")
        else:
            schedule_time = start_at.astimezone(timezone.utc).isoformat()
            try:
                result = api_request(
                    session,
                    "POST",
                    "/api/emails/schedule",
                    json={
                        "subject": subject.strip(),
                        "body": body.strip(),
                        "recipients": recipients,
                        "startTime": schedule_time,
                        "delaySeconds": delay_seconds,
                        "hourlyLimit": hourly_limit,
                        "idempotencyKey": st.session_state["schedule_idempotency_key"],
                    },
                )
                st.session_state["schedule_idempotency_key"] = str(uuid4())
                st.success(f"Scheduled {result['scheduled']} email(s).")
                st.rerun()
            except (requests.RequestException, RuntimeError) as error:
                st.error(str(error))

slack_left, slack_right = st.columns([1, 3])
with slack_left:
    try:
        slack_status = api_request(session, "GET", "/api/slack/status")
        if slack_status["connected"]:
            st.success(f"Slack connected: {slack_status.get('channel') or slack_status.get('team') or 'workspace'}")
            if st.button("Send Slack test"):
                api_request(session, "POST", "/api/slack/test")
                st.toast("Slack test message sent.")
            if st.button("Disconnect Slack"):
                api_request(session, "DELETE", "/api/slack")
                st.rerun()
        elif slack_status["configured"]:
            connect = api_request(session, "GET", "/api/slack/connect-url")
            st.link_button("Connect Slack", connect["url"])
        else:
            st.caption("Slack OAuth is not configured.")
    except (requests.RequestException, RuntimeError) as error:
        st.warning(f"Slack status unavailable: {error}")

tab_scheduled, tab_sent = st.tabs(["Scheduled emails", "Sent emails"])
for tab, tab_name in ((tab_scheduled, "scheduled"), (tab_sent, "sent")):
    with tab:
        search, refresh = st.columns([4, 1])
        query = search.text_input("Search recipient or subject", key=f"search_{tab_name}", label_visibility="collapsed")
        page = st.number_input("Page", min_value=1, value=1, step=1, key=f"page_{tab_name}")
        if refresh.button("Refresh", key=f"refresh_{tab_name}"):
            st.rerun()
        try:
            params = {"tab": tab_name, "q": query, "page": int(page), "limit": PAGE_SIZE}
            page_data = api_request(session, "GET", "/api/emails", params=params)
        except (requests.RequestException, RuntimeError) as error:
            st.error(f"Could not load email list: {error}")
            continue

        items = page_data["items"]
        if not items:
            st.info("No emails match this view.")
            continue

        rows = []
        for email in items:
            timestamp = email["sentAt"] if tab_name == "sent" else email["scheduledAt"]
            rows.append(
                {
                    "Recipient": email["toEmail"],
                    "Subject": email["subject"],
                    "Time": timestamp,
                    "Status": email["status"],
                    "Sender": email["senderEmail"],
                    "Preview": email.get("previewUrl") or "",
                    "Error": email.get("error") or "",
                }
            )
        st.dataframe(
            rows,
            use_container_width=True,
            hide_index=True,
            column_config={"Preview": st.column_config.LinkColumn("Preview", display_text="Open")},
        )
        start = (int(page) - 1) * PAGE_SIZE + 1
        end = min(int(page) * PAGE_SIZE, page_data["total"])
        st.caption(f"Showing {start}–{end} of {page_data['total']} emails")

st.caption("Sending, rate limiting, persistence, and Slack notifications are handled by the ReachInbox API and worker.")
