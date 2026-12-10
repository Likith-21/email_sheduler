from __future__ import annotations

import csv
import io
import math
import re
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import streamlit as st


st.set_page_config(page_title="ReachInbox Scheduler", page_icon="✉️", layout="wide")

PAGE_SIZE = 15
EMAIL_PATTERN = re.compile(
    r"^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?"
    r"(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$",
    re.IGNORECASE,
)


def extract_emails(content: str) -> tuple[list[str], int]:
    try:
        rows = csv.reader(io.StringIO(content))
        candidates = [cell.strip() for row in rows for cell in row]
    except csv.Error:
        candidates = content.split()

    addresses: list[str] = []
    seen: set[str] = set()
    duplicates = 0
    pattern = r"[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}"
    for candidate in candidates:
        for match in re.findall(pattern, candidate, re.IGNORECASE):
            address = match.lower()
            if not EMAIL_PATTERN.fullmatch(address):
                continue
            if address in seen:
                duplicates += 1
                continue
            seen.add(address)
            addresses.append(address)
    return addresses, duplicates


def update_simulated_sends(emails: list[dict[str, str]]) -> bool:
    now = datetime.now(timezone.utc)
    changed = False
    for email in emails:
        if email["status"] != "Scheduled":
            continue
        due_at = datetime.fromisoformat(email["scheduled_at"])
        if due_at <= now:
            email["status"] = "Sent (simulated)"
            email["sent_at"] = now.isoformat()
            changed = True
    return changed


if not st.session_state.get("demo_user"):
    st.title("✉️ ReachInbox Scheduler")
    st.write("Explore the campaign dashboard in demo mode.")
    st.info("Demo only: emails are not sent, and your campaigns are stored only for this browser session.")
    if st.button("Continue to demo dashboard", type="primary"):
        st.session_state["demo_user"] = "Demo User"
        st.session_state["emails"] = []
        st.rerun()
    st.stop()

st.session_state.setdefault("emails", [])
emails: list[dict[str, str]] = st.session_state["emails"]
if update_simulated_sends(emails):
    st.session_state["emails"] = emails

with st.sidebar:
    st.markdown("### Demo User")
    st.caption("demo@reachinbox.local")
    st.button("Log out", on_click=lambda: st.session_state.clear(), use_container_width=True)

st.title("Campaigns")
st.caption("Schedule and review sample campaigns.")
st.warning("Demo mode — no real email is sent. Data lasts only for this browser session.", icon="⚠️")

scheduled_count = sum(email["status"] == "Scheduled" for email in emails)
sent_count = sum(email["status"] == "Sent (simulated)" for email in emails)
metrics = st.columns(4)
for column, label, value in zip(
    metrics,
    ("Scheduled", "Processing", "Sent (simulated)", "Failed"),
    (scheduled_count, 0, sent_count, 0),
):
    column.metric(label, value)

with st.expander("Compose new email", expanded=False):
    with st.form("compose_email", clear_on_submit=True):
        subject = st.text_input("Subject")
        body = st.text_area("Body")
        uploaded = st.file_uploader("Lead list (CSV or text)", type=["csv", "txt"])
        start_at = st.datetime_input("Start time", value=datetime.now() + timedelta(minutes=2))
        first, second = st.columns(2)
        delay_seconds = first.number_input("Delay between emails (seconds)", min_value=0.0, value=2.0, step=1.0)
        hourly_limit = second.number_input("Hourly limit per sender", min_value=1, value=50, step=1)
        submit = st.form_submit_button("Schedule campaign", type="primary")

    if uploaded is not None:
        recipients, duplicate_count = extract_emails(
            uploaded.getvalue().decode("utf-8-sig", errors="replace")
        )
        st.caption(
            f"{len(recipients)} valid unique email addresses detected; "
            f"{duplicate_count} duplicates ignored."
        )
    else:
        recipients = []

    if submit:
        if not subject.strip() or not body.strip() or not recipients:
            st.error("Subject, body, and at least one valid recipient are required.")
        else:
            start_iso = start_at.astimezone(timezone.utc).isoformat()
            base_time = datetime.fromisoformat(start_iso)
            sender_addresses = (
                "sender-1@example.test",
                "sender-2@example.test",
                "sender-3@example.test",
            )
            capacity_per_hour = int(hourly_limit) * len(sender_addresses)
            for index, recipient in enumerate(recipients):
                hour_offset = index // capacity_per_hour
                position_in_hour = index % capacity_per_hour
                scheduled_at = base_time + timedelta(
                    hours=hour_offset,
                    seconds=position_in_hour * delay_seconds,
                )
                emails.append(
                    {
                        "id": str(uuid4()),
                        "recipient": recipient,
                        "subject": subject.strip(),
                        "body": body.strip(),
                        "scheduled_at": scheduled_at.isoformat(),
                        "sent_at": "",
                        "status": "Scheduled",
                        "sender": sender_addresses[index % len(sender_addresses)],
                    }
                )
            st.session_state["emails"] = emails
            st.success(f"Scheduled {len(recipients)} simulated email(s).")
            st.rerun()

tab_scheduled, tab_sent = st.tabs(["Scheduled emails", "Sent emails"])
for tab, tab_name, status in (
    (tab_scheduled, "scheduled", "Scheduled"),
    (tab_sent, "sent", "Sent (simulated)"),
):
    with tab:
        search, refresh = st.columns([4, 1])
        query = search.text_input(
            "Search recipient or subject",
            key=f"search_{tab_name}",
            label_visibility="collapsed",
        )
        if refresh.button("Refresh", key=f"refresh_{tab_name}"):
            st.rerun()

        filtered = [
            email
            for email in emails
            if email["status"] == status
            and (
                not query.strip()
                or query.casefold() in email["recipient"].casefold()
                or query.casefold() in email["subject"].casefold()
            )
        ]
        filtered.sort(key=lambda email: email["scheduled_at"], reverse=True)

        if not filtered:
            st.info("No emails match this view.")
            continue

        page_count = max(1, math.ceil(len(filtered) / PAGE_SIZE))
        page = st.number_input(
            "Page",
            min_value=1,
            max_value=page_count,
            value=1,
            step=1,
            key=f"page_{tab_name}",
        )
        offset = (int(page) - 1) * PAGE_SIZE
        current_page = filtered[offset : offset + PAGE_SIZE]
        rows = []
        for email in current_page:
            timestamp = email["sent_at"] if status == "Sent (simulated)" else email["scheduled_at"]
            rows.append(
                {
                    "Recipient": email["recipient"],
                    "Subject": email["subject"],
                    "Time": timestamp,
                    "Status": email["status"],
                    "Sender": email["sender"],
                }
            )
        st.dataframe(rows, use_container_width=True, hide_index=True)
        st.caption(f"Showing {offset + 1}–{offset + len(current_page)} of {len(filtered)} emails")

st.caption("To send real email, deploy the Express API, Postgres, and Redis worker separately.")
