
import os
from html import escape
from urllib.parse import urlencode

from azure.communication.email import EmailClient

# Must stay equal to the token expiry in services/auth_service.py
# (request_password_reset -> timedelta(minutes=5)).
PASSWORD_RESET_EXPIRY_MINUTES = 5

_BUTTON_BLUE = "#2563EB"


def build_password_reset_content(reset_link: str) -> dict:
    """Build the subject, plain-text and HTML bodies for one reset link.

    The same (escaped) URL is used for the button and the fallback link.
    """
    safe_link = escape(reset_link, quote=True)

    plain_text = (
        "Reset your password\n\n"
        "We received a request to reset your password for your Meridian \u2013 Nova account. "
        "Use this link to choose a new password:\n\n"
        f"{reset_link}\n\n"
        f"This link will expire in {PASSWORD_RESET_EXPIRY_MINUTES} minutes and can only be used once. "
        "If you did not request a password reset, you can safely ignore this email.\n"
    )

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Reset your password</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:20px;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
        <tr>
          <td style="padding:44px 40px 40px 40px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">

            <h1 style="margin:0 0 28px 0;font-size:26px;line-height:32px;font-weight:700;color:#0f172a;text-align:center;">Reset your password</h1>

            <p style="margin:0 0 32px 0;font-size:16px;line-height:26px;color:#475569;">
              We received a request to reset your password for your Meridian &ndash; Nova account. Click the button below to choose a new password:
            </p>

            <table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 32px auto;">
              <tr>
                <td align="center" bgcolor="{_BUTTON_BLUE}" style="background-color:{_BUTTON_BLUE};border-radius:12px;">
                  <a href="{safe_link}" target="_blank" style="display:inline-block;padding:15px 36px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;line-height:20px;color:#ffffff !important;text-decoration:none;border-radius:12px;"><span style="color:#ffffff;">Reset Password</span></a>
                </td>
              </tr>
            </table>

            <p style="margin:0 0 24px 0;font-size:14px;line-height:22px;color:#64748b;">
              This link will expire in <strong style="color:#475569;">{PASSWORD_RESET_EXPIRY_MINUTES} minutes</strong> and can only be used once. If you did not request a password reset, you can safely ignore this email.
            </p>

            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr><td style="border-top:1px solid #e2e8f0;font-size:0;line-height:0;height:1px;">&nbsp;</td></tr>
            </table>

            <p style="margin:24px 0 8px 0;font-size:14px;line-height:22px;color:#94a3b8;">
              If the button above does not work, copy and paste this link into your browser:
            </p>
            <p style="margin:0;font-size:14px;line-height:22px;word-break:break-all;">
              <a href="{safe_link}" target="_blank" style="color:{_BUTTON_BLUE};text-decoration:underline;">{safe_link}</a>
            </p>

          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
"""

    return {
        "subject": "Reset your Meridian AI Arena password",
        "plainText": plain_text,
        "html": html,
    }


def send_password_reset_email(to_email: str, token: str) -> None:
    """Send a password-reset link through Azure Communication Services."""

    connection_string = os.getenv("AZURE_COMMUNICATION_CONNECTION_STRING")
    sender_address = os.getenv("AZURE_SENDER_ADDRESS")
    frontend_reset_url = os.getenv("FRONTEND_RESET_URL")

    if not all([connection_string, sender_address, frontend_reset_url]):
        raise RuntimeError(
            "Missing Azure Communication Services email configuration."
        )

    reset_link = (
        f"{frontend_reset_url.rstrip('/')}?"
        f"{urlencode({'token': token})}"
    )

    message = {
        "senderAddress": sender_address,
        "recipients": {
            "to": [{"address": to_email}]
        },
        "content": build_password_reset_content(reset_link),
    }

    client = EmailClient.from_connection_string(connection_string)
    poller = client.begin_send(message)
    result = poller.result()

    if result.get("status") != "Succeeded":
        raise RuntimeError(
            f"Azure email sending failed: {result.get('error', 'Unknown error')}"
        )
