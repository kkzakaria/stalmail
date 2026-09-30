#!/usr/bin/env python3
"""Spike jetable : dépose un mail pour alice via le SMTP local (port 2525)."""
import smtplib, sys, time
from email.message import EmailMessage

m = EmailMessage()
m["From"] = "bob@remote.test"
m["To"] = sys.argv[1] if len(sys.argv) > 1 else "alice@example.test"
m["Subject"] = sys.argv[2] if len(sys.argv) > 2 else f"spike push {time.strftime('%H:%M:%S')}"
m.set_content("Bonjour Alice, test de push.")
with smtplib.SMTP("127.0.0.1", 2525, timeout=10) as s:
    s.send_message(m)
print("sent", m["Subject"])
