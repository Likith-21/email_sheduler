from __future__ import annotations

import csv
import html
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

st.markdown(
    """
    <style>
    :root {
        --canvas: #f6f5f1;
        --surface: #ffffff;
        --ink: #16181d;
        --muted: #6b7280;
        --line: #e6e4dd;
        --brand: #14532d;
        --brand-light: #f0fdf4;
    }
    html, body, [data-testid="stAppViewContainer"] {
        background: var(--canvas);
        color: var(--ink);
        font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif;
    }
    [data-testid="stHeader"], [data-testid="stSidebar"], footer { display: none; }
    [data-testid="stMainBlockContainer"] {
        max-width: 1152px;
        padding: 0 24px 48px;
    }
    .app-header {
        height: 65px;
        margin: 0 -24px 30px;
        padding: 0 24px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        border-bottom: 1px solid var(--line);
        background: rgba(255,255,255,.94);
    }
    .brand-wrap, .user-wrap { display: flex; align-items: center; gap: 10px; }
    .brand-mark {
        width: 32px; height: 32px; display: inline-flex; align-items: center;
        justify-content: center; border-radius: 9px; color: #dcfce7;
        background: var(--brand); font-size: 16px;
    }
    .brand-name { color: var(--ink); font-size: 16px; font-weight: 750; }
    .user-name { font-size: 13px; font-weight: 700; line-height: 1.15; text-align: right; }
    .user-email { color: var(--muted); font-size: 11px; text-align: right; }
    .avatar {
        display: inline-flex; width: 32px; height: 32px; align-items: center;
        justify-content: center; border-radius: 50%; background: #dcfce7;
        color: var(--brand); font-size: 12px; font-weight: 700;
    }
    .demo-note {
        margin: 18px 0 20px; padding: 10px 13px; border: 1px solid #bbf7d0;
        border-radius: 10px; background: var(--brand-light); color: #14532d;
        font-size: 12px; line-height: 1.5;
    }
    .table-shell {
        overflow: hidden; border: 1px solid var(--line); border-radius: 16px;
        background: var(--surface);
    }
    table.email-table { width: 100%; border-collapse: collapse; text-align: left; font-size: 13px; }
    .email-table th {
        padding: 13px 20px; border-bottom: 1px solid var(--line); color: var(--muted);
        font-size: 10px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase;
    }
    .email-table td { padding: 14px 20px; border-bottom: 1px solid #efeee9; }
    .email-table tbody tr:last-child td { border-bottom: 0; }
    .email-table tbody tr:hover { background: #fafaf8; }
    .email-address { font-weight: 650; }
    .email-subject { color: #343840; }
    .email-time { color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .status-pill {
        display: inline-block; padding: 4px 9px; border-radius: 999px;
        background: #f0fdf4; color: #166534; font-size: 11px; font-weight: 700;
    }
    .empty-state { padding: 54px 20px 50px; text-align: center; }
    .empty-icon {
        width: 42px; height: 42px; margin: 0 auto 13px; display: flex; align-items: center;
        justify-content: center; border-radius: 13px; background: #f0fdf4; font-size: 20px;
    }
    .empty-title { margin: 0 0 6px; color: var(--ink); font-size: 15px; font-weight: 750; }
    .empty-copy { margin: 0; color: var(--muted); font-size: 12px; }
    div[data-testid="stTextInput"] input, div[data-testid="stTextArea"] textarea,
    div[data-testid="stNumberInput"] input, div[data-testid="stDateTimeInput"] input {
        border-color: var(--line); border-radius: 9px; background: #fff;
    }
    div[data-testid="stTextInput"] input:focus, div[data-testid="stTextArea"] textarea:focus {
        border-color: #15803d; box-shadow: 0 0 0 1px #15803d;
    }
    div[data-testid="stButton"] > button {
        min-height: 40px; border: 1px solid var(--line); border-radius: 9px;
        background: #fff; color: var(--ink); font-size: 13px; font-weight: 650;
    }
    div[data-testid="stButton"] > button[kind="primary"] {
        border-color: var(--brand); background: var(--brand); color: #fff;
    }
    div[data-testid="stButton"] > button:hover { border-color: #15803d; color: var(--brand); }
    div[data-testid="stButton"] > button[kind="primary"]:hover {
        border-color: #166534; background: #166534; color: #fff;
    }
    div[data-testid="stRadio"] > div[role="radiogroup"] {
        gap: 4px; padding: 4px; border: 1px solid var(--line);
        border-radius: 12px; background: #fff; width: fit-content;
    }
    div[data-testid="stRadio"] label {
        padding: 7px 12px; border-radius: 8px; color: var(--muted);
        font-size: 12px; font-weight: 650;
    }
    div[data-testid="stRadio"] label:has(input:checked) { background: var(--brand); color: #fff; }
    div[data-testid="stRadio"] label p { font-size: 12px; }
    [data-testid="stFileUploader"] section {
        border: 1.5px dashed var(--line); border-radius: 12px; background: #fff;
    }
    [data-testid="stDialog"] { border-radius: 16px; }
    @media (max-width: 640px) {
        [data-testid="stMainBlockContainer"] { padding-right: 14px; padding-left: 14px; }
        .app-header { margin-right: -14px; margin-left: -14px; padding: 0 14px; }
        .user-email { display: none; }
        .email-table th, .email-table td { padding: 12px 10px; }
    }
    </style>
    """,
    unsafe_allow_html=True,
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


def update_simulated_sends(emails: list[dict[str, str]]) -> None:
    now = datetime.now(timezone.utc)
    for email in emails:
        if email["status"] != "Scheduled":
            continue
        due_at = datetime.fromisoformat(email["scheduled_at"])
        if due_at <= now:
            email["status"] = "Sent (simulated)"
            email["sent_at"] = now.isoformat()


def format_time(value: str) -> str:
    formatted = datetime.fromisoformat(value).astimezone().strftime("%b %d, %Y · %I:%M %p")
    return formatted.replace(" 0", " ", 1)


def render_email_table(rows: list[dict[str, str]], is_sent: bool) -> None:
    time_label = "Sent time" if is_sent else "Scheduled time"
    table_rows = []
    for email in rows:
        timestamp = email["sent_at"] if is_sent else email["scheduled_at"]
        table_rows.append(
            "<tr>"
            f'<td><span class="email-address">{html.escape(email["recipient"])}</span></td>'
            f'<td><span class="email-subject">{html.escape(email["subject"])}</span></td>'
            f'<td><span class="email-time">{html.escape(format_time(timestamp))}</span></td>'
            f'<td><span class="status-pill">{html.escape(email["status"])}</span></td>'
            "</tr>"
        )
    st.markdown(
        '<div class="table-shell"><table class="email-table"><thead><tr>'
        f"<th>Email</th><th>Subject</th><th>{time_label}</th><th>Status</th>"
        "</tr></thead><tbody>"
        + "".join(table_rows)
        + "</tbody></table></div>",
        unsafe_allow_html=True,
    )


@st.dialog("Compose new email", width="large", dismissible=False)
def compose_dialog() -> None:
    form_id = st.session_state.setdefault("compose_form_id", 0)
    st.caption("Upload a lead list and configure when the demo should simulate sending.")
    subject = st.text_input(
        "Subject",
        placeholder="Quick question about your onboarding",
        key=f"compose_subject_{form_id}",
    )
    body = st.text_area(
        "Body",
        placeholder="Write your email...",
        height=120,
        key=f"compose_body_{form_id}",
    )
    uploaded = st.file_uploader(
        "Leads", type=["csv", "txt"], key=f"lead_file_{form_id}"
    )
    recipients: list[str] = []
    duplicate_count = 0
    if uploaded is not None:
        recipients, duplicate_count = extract_emails(
            uploaded.getvalue().decode("utf-8-sig", errors="replace")
        )
        st.caption(
            f"{len(recipients)} email address(es) detected"
            + (f" ({duplicate_count} duplicates ignored)" if duplicate_count else "")
        )

    start_at = st.datetime_input(
        "Start time",
        value=datetime.now() + timedelta(minutes=2),
        key=f"compose_start_{form_id}",
    )
    delay, hourly_limit = st.columns(2)
    delay_seconds = delay.number_input(
        "Delay between emails (seconds)",
        min_value=0.0,
        value=2.0,
        step=1.0,
        key=f"compose_delay_{form_id}",
    )
    limit = hourly_limit.number_input(
        "Hourly limit (emails / hour / sender)",
        min_value=1,
        value=50,
        step=1,
        key=f"compose_limit_{form_id}",
    )
    sender_count = 3
    if recipients:
        capacity_per_hour = int(limit) * sender_count
        overflow = max(0, len(recipients) - capacity_per_hour)
        span_seconds = max(0, len(recipients) - 1) * delay_seconds
        st.info(
            f"Emails are spaced over {math.ceil(span_seconds)} seconds. "
            f"Capacity is {capacity_per_hour}/hour across {sender_count} demo senders."
            + (f" {overflow} will be scheduled in later hours." if overflow else "")
        )

    cancel, submit = st.columns([1, 1])
    if cancel.button("Cancel", use_container_width=True):
        st.session_state["open_compose"] = False
        st.session_state["compose_form_id"] = form_id + 1
        st.rerun()
    if submit.button("Schedule" + (f" {len(recipients)} emails" if recipients else ""), type="primary", use_container_width=True):
        errors = []
        if not subject.strip():
            errors.append("Subject is required.")
        if not body.strip():
            errors.append("Body is required.")
        if not recipients:
            errors.append("Upload a file containing at least one valid email address.")
        if errors:
            for error in errors:
                st.error(error)
        else:
            start_iso = start_at.astimezone(timezone.utc).isoformat()
            base_time = datetime.fromisoformat(start_iso)
            sender_addresses = (
                "sender-1@example.test",
                "sender-2@example.test",
                "sender-3@example.test",
            )
            capacity = int(limit) * len(sender_addresses)
            emails = st.session_state["emails"]
            for index, recipient in enumerate(recipients):
                scheduled_at = base_time + timedelta(
                    hours=index // capacity,
                    seconds=(index % capacity) * delay_seconds,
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
            st.session_state["active_tab"] = "Scheduled Emails"
            st.session_state["open_compose"] = False
            st.session_state["compose_form_id"] = form_id + 1
            st.success(f"Scheduled {len(recipients)} simulated email(s).")
            st.rerun()


if not st.session_state.get("demo_user"):
    st.markdown(
        '<div class="app-header"><div class="brand-wrap"><span class="brand-mark">✉</span>'
        '<span class="brand-name">Scheduler</span></div></div>',
        unsafe_allow_html=True,
    )
    _, login_card, _ = st.columns([1, 1.2, 1])
    with login_card:
        st.markdown("## Email Scheduler")
        st.write("Schedule outreach at scale. Sign in to manage your campaigns.")
        st.info("Demo mode only. No emails are sent and campaign data is temporary.")
        if st.button("Continue to Demo Account", type="primary", use_container_width=True):
            st.session_state["demo_user"] = "Demo User"
            st.session_state["emails"] = []
            st.rerun()
    st.stop()

st.session_state.setdefault("emails", [])
st.session_state.setdefault("active_tab", "Scheduled Emails")
emails: list[dict[str, str]] = st.session_state["emails"]
update_simulated_sends(emails)

st.markdown(
    '<div class="app-header"><div class="brand-wrap"><span class="brand-mark">✉</span>'
    '<span class="brand-name">Scheduler</span></div>'
    '<div class="user-wrap"><div><div class="user-name">Demo User</div>'
    '<div class="user-email">demo@reachinbox.local</div></div><span class="avatar">DU</span></div></div>',
    unsafe_allow_html=True,
)

title, slack_col, queue_col, compose_col = st.columns([3.4, 1.15, 1.15, 1.75])
title.markdown(
    '<h1 style="font-size:25px;line-height:1.2;margin:0 0 5px;font-weight:750">Campaigns</h1>'
    '<p style="font-size:13px;color:#6b7280;margin:0">Review scheduled and sent email campaigns.</p>',
    unsafe_allow_html=True,
)
slack_col.button("Connect Slack", disabled=True, help="Slack alerts are unavailable in demo mode.", use_container_width=True)
queue_col.button("Queue monitor", disabled=True, help="The live queue is not available in demo mode.", use_container_width=True)
if compose_col.button("+  Compose New Email", type="primary", use_container_width=True):
    st.session_state["open_compose"] = True

st.markdown(
    '<div class="demo-note"><strong>Demo mode:</strong> emails are not sent. '
    "Scheduled emails move to Sent when their time arrives; data is kept only for this browser session.</div>",
    unsafe_allow_html=True,
)

scheduled_count = sum(email["status"] == "Scheduled" for email in emails)
sent_count = sum(email["status"] == "Sent (simulated)" for email in emails)
tab_col, search_col = st.columns([2.4, 1.4], vertical_alignment="center")
with tab_col:
    selected_tab = st.radio(
        "Email status",
        [
            f"Scheduled Emails  {scheduled_count}",
            f"Sent Emails  {sent_count}",
        ],
        index=0 if st.session_state["active_tab"].startswith("Scheduled") else 1,
        horizontal=True,
        label_visibility="collapsed",
        key="email_tabs",
    )
    st.session_state["active_tab"] = "Sent Emails" if selected_tab.startswith("Sent") else "Scheduled Emails"
with search_col:
    search = st.text_input(
        "Search emails",
        placeholder="Search recipient, subject or body",
        label_visibility="collapsed",
        key="email_search",
    ).strip().casefold()

is_sent = st.session_state["active_tab"] == "Sent Emails"
view_status = "Sent (simulated)" if is_sent else "Scheduled"
filtered = [
    email
    for email in emails
    if email["status"] == view_status
    and (
        not search
        or search in email["recipient"].casefold()
        or search in email["subject"].casefold()
        or search in email["body"].casefold()
    )
]
filtered.sort(key=lambda email: email["scheduled_at"], reverse=True)

if not filtered:
    heading = "No matching emails" if search else ("No sent emails yet" if is_sent else "No scheduled emails")
    description = (
        "Try a different recipient, subject or keyword."
        if search
        else (
            "Emails appear here once their scheduled time arrives (simulated)."
            if is_sent
            else "Compose a campaign and your upcoming emails will show up here."
        )
    )
    st.markdown(
        '<div class="table-shell"><div class="empty-state"><div class="empty-icon">✉</div>'
        f'<p class="empty-title">{heading}</p><p class="empty-copy">{description}</p>'
        "</div></div>",
        unsafe_allow_html=True,
    )
    if not is_sent and not search:
        st.button(
            "Compose New Email",
            on_click=lambda: st.session_state.update({"open_compose": True}),
        )
else:
    page_count = max(1, math.ceil(len(filtered) / PAGE_SIZE))
    page = int(st.session_state.get("email_page", 1))
    if page > page_count:
        page = 1
        st.session_state["email_page"] = page
    current_page = filtered[(page - 1) * PAGE_SIZE : page * PAGE_SIZE]
    render_email_table(current_page, is_sent)
    left, middle, right = st.columns([2, 1, 2])
    left.caption(f"Showing {(page - 1) * PAGE_SIZE + 1}–{(page - 1) * PAGE_SIZE + len(current_page)} of {len(filtered)} emails")
    with middle:
        st.caption(f"Page {page} of {page_count}")
    with right:
        previous, next_page = st.columns(2)
        if previous.button("← Previous", disabled=page <= 1, use_container_width=True):
            st.session_state["email_page"] = page - 1
            st.rerun()
        if next_page.button("Next →", disabled=page >= page_count, use_container_width=True):
            st.session_state["email_page"] = page + 1
            st.rerun()

if st.session_state.get("open_compose", False):
    compose_dialog()

st.markdown(
    '<div style="height:16px"></div><p style="text-align:center;color:#8b8d92;font-size:11px">'
    "Demo-only dashboard · No real email delivery</p>",
    unsafe_allow_html=True,
)
