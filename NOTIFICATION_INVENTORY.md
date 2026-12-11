# RIGR notification inventory

## Community

Sent by [server/routes/post.js](server/routes/post.js).

| Why it sends | Text |
| --- | --- |
| An eligible recipient is @mentioned in a visible post or reply | You were mentioned in a post. |
| An eligible recipient’s post gets a visible reply | New reply to your post. |

If the same recipient qualifies for a mention and a reply on one post, the mention text takes precedence. [The This Fixed It action](src/pages/Community.jsx) records a helpful mark and sends no notification. The project has no separate comment-like notification.

## Staff actions

Sent by [src/pages/admin/Queues.jsx](src/pages/admin/Queues.jsx) via the notification API.

| Why it sends | Text |
| --- | --- |
| Vendor account approved | Your RIGR account is approved. Welcome! |
| Vendor account rejected or sent back for changes | Your RIGR account needs changes. Please open the app. |
| Machine approved and made live from the queue | Your machine is now live. |
| Machine sent back for changes from the queue | Your machine needs changes. Please open the app. |
| Replacement machinery document approved | Your machine document update was approved. |
| Replacement machinery document declined | Your machine document update was declined. |
| Flagged machine photo removed | A photo was removed from your machine. Please add another. |
| Technician assigned | A RIGR technician is assigned to your request. |
| Technician visit marked complete | Your RIGR technician visit was marked complete. |
| Technician request declined | Your technician request was declined. |
| Other technician status handled by the queue | Your technician request was updated. |
| Operator request marked as matching | RIGR is matching an operator to your request. |
| Operator marked as provided | RIGR has found an operator for you. We will share the details with you. |
| Operator request declined | Your operator request was declined. |
| Other operator status handled by the queue | Your operator request was updated. |
| Parking request approved | Your parking request is approved. |
| Parking request declined | Your parking request was declined. |
| Staff issues a strike after reviewing community feedback | After reviewing your feedback, we got a strike for your account. |
| Staff adds an order | A new order was added to your account. |
| Staff changes an order’s status | Your order is now {confirmed / in progress / completed / cancelled}. |
| Staff changes the payment status | Your order payment is now {pending / paid}. |
| Staff uploads payment advice | A payment advice is ready to download. |

[src/pages/Equipment.jsx](src/pages/Equipment.jsx) separately sends **“A machine was added to your account and approved by RIGR.”** when staff approves a machine created for the assigned vendor from the equipment form.

## Request confirmations

[Parking.jsx](src/pages/Parking.jsx) and [Equipment.jsx](src/pages/Equipment.jsx) call [requestNotifications.js](src/lib/requestNotifications.js) after the corresponding request is saved. [The notification API](server/routes/notify.js) checks the request belongs to the signed-in account and verifies cancelled status before sending a cancellation.

| Why it sends | Text |
| --- | --- |
| Parking request submitted | Your parking request was received. |
| Parking request cancelled | Your parking request was cancelled. |
| Operator request submitted | Your operator request was received. |
| Operator request cancelled | Your operator request was cancelled. |
| Technician request submitted | Your technician request was received. |
| Technician request cancelled | Your technician request was cancelled. |

## Delivery and storage

- [server/routes/notify.js](server/routes/notify.js) also accepts staff-supplied message text up to 140 characters. The table above lists the staff messages wired into the app.
- [server/_lib.js](server/_lib.js) saves alerts in Supabase and sends the same text to enrolled phones under the title **RIGR**. [public/sw.js](public/sw.js) displays the phone banner. Its fallback body is **“You have a new update.”** A phone tap opens the app with the saved notification ID.
- [Me.jsx](src/pages/Me.jsx) shows the saved inbox. [App.jsx](src/App.jsx) marks the matching notification as read for the signed-in owner when opened from the inbox or a new phone push. [Login.jsx](src/pages/Login.jsx) preserves the destination when the vendor must sign in first.
- [The retention migration](supabase/migrations/20261212093000_notification_retention.sql) runs every minute and deletes read and unread rows once they reach 48 hours old. It also picks up existing expired rows on its first run.
- [src/lib/demo.js](src/lib/demo.js) simulates alerts locally. Its community copy is **“You were mentioned in a chat”** and **“New reply to your thread”**. It also simulates the six request confirmations and staff-supplied copy.

## WhatsApp and authentication email

These messages go through the configured provider. The 48-hour cleanup applies to the Supabase app inbox.

| Source | Recipient and trigger | Text and parameters |
| --- | --- | --- |
| [server/routes/send-otp.js](server/routes/send-otp.js) | User requests a WhatsApp sign-in code | Meta template `WHATSAPP_OTP_TEMPLATE` (default `rigr_otp`) supplies the wording. The app passes the six-digit code into the body and button. |
| [server/routes/digest.js](server/routes/digest.js) | Approved vendors and owners with a mobile number who opted in, Monday 9:30 a.m. IST | Meta template `WHATSAPP_DIGEST_TEMPLATE` supplies the wording. The app passes the last seven days’ visible post and solved-message counts. |
| [server/routes/health-alert.js](server/routes/health-alert.js) and [shared/health.js](shared/health.js) | Configured admin phone at 9 a.m. IST when a threshold is exceeded | Meta template `WHATSAPP_ALERT_TEMPLATE` wraps up to four titles. The possible titles are listed below. |
| [src/lib/supa.js](src/lib/supa.js) and [src/lib/adminPasswordRecovery.js](src/lib/adminPasswordRecovery.js) | Vendor or staff requests a password reset code | Supabase Auth sends the project’s **Reset password** template via configured SMTP. The exact subject and body live in the Supabase dashboard. |

Staff WhatsApp health alert titles:

- No community names left
- Only {count} community names left
- {count} community names left
- File storage {percent}% full
- Database {percent}% full
- Message-checking budget {percent}% used this month
- An owner has waited {hours} hours for approval
- {count} technician request is / requests are past the promised time
- {count} chat items waiting for review
- {count} photos waiting for review
- {count} parking request has / requests have waited over 2 days
