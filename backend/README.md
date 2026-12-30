# Login screen, Secretary's admin and Meeting RSVP: the Amazon part

This folder is server code. **Never upload it to the website bucket.** No passwords belong in this folder: this repository is public.

It has two parts:

- **`front-door.js`** runs on CloudFront before any page is sent. No valid pass, no members' page, PDF or calendar.
- **`index.mjs`** runs on Lambda. It checks passwords, gives out passes, and saves everything for `members/secretary.html` (admin) and `members/dining.html` (Meeting RSVP).

On GitHub, or opened on your own computer, the pages run as a preview: changes stay in the visitor's own browser. `members/gate.js` works out which by itself. **The same files work in both places, so nothing needs changing at launch.**

## What it needs (in the Lodge's own AWS account, region eu-west-2)

1. **The private website bucket and CloudFront**, from the hosting move plan. Steps 7 to 9 below lock the members' area. Do them before uploading anything private.
2. **DynamoDB table** `ecgl-lodge`. Partition key `pk` (String), sort key `sk` (String), on-demand. Turn on point-in-time recovery (backups). Turn on Time to live, attribute name `expires` (it clears out old counts of wrong passwords).
3. **Lambda function** `ecgl-secretary-admin`, Node.js 22 or newer. Paste in `index.mjs`, click Deploy. Timeout: 30 seconds. Settings (environment variables):

   | Name | Value |
   |---|---|
   | `MEMBER_USERNAME` | the username all members share |
   | `MEMBER_PASSWORD` | the password all members share, 8 characters or more. Not the demo one: that is public |
   | `ADMIN_USERNAME` | the Secretary's username, different from the members' one |
   | `ADMIN_PASSWORD` | the Secretary's password, 12 characters or more, different from the members' one |
   | `SESSION_SECRET` | 40 or more random letters and numbers |
   | `TABLE` | `ecgl-lodge` |
   | `WEBSITE_BUCKET` | the website bucket's name |

4. **Permissions** for the function's role (replace ACCOUNT and BUCKET):

   ```json
   { "Version": "2012-10-17", "Statement": [
     { "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query"], "Resource": "arn:aws:dynamodb:eu-west-2:ACCOUNT:table/ecgl-lodge" },
     { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": ["arn:aws:s3:::BUCKET/members/documents/doc_*", "arn:aws:s3:::BUCKET/members/live/site-data.js"] }
   ] }
   ```

5. **Function URL**: auth type NONE (the code refuses anything that did not come through the website). Leave the CORS box **unticked**.
6. **Bucket CORS** (lets the Secretary's browser send PDFs to the bucket): allow method `PUT` and header `content-type` from the site's address.
7. **CloudFront Function**, runtime `cloudfront-js-2.0`. Paste in `front-door.js`, then replace `PASTE-THE-SECRET-HERE` with the same `SESSION_SECRET` as in step 3. Do that on Amazon only, never in this repository. Publish it.
8. **CloudFront behaviours** (rules for which address goes where). All three redirect HTTP to HTTPS and have the function from step 7 as their **viewer request** function:

   | Path | Goes to | Settings |
   |---|---|---|
   | `/api` | the Function URL (add it as a second origin, HTTPS only) | All methods allowed. Cache policy `CachingDisabled`. Origin request policy `AllViewerExceptHostHeader` |
   | `/members/*` | the website bucket | A response headers policy that adds `Cache-Control: no-store`, with Origin override ticked, so Back shows nothing after signing out |
   | Default | the website bucket | As in the hosting move plan |

   **The Default behaviour needs the function too.** Without it, a disguised address could get round the lock.
9. **Check the locks before uploading anything private**, in a private browser window: a members' page, a PDF's address, `members/events.js` and `members/secretary.html` must each refuse you or show the login screen.
10. The Secretary signs in. The first visit copies the calendar over from `events.js`. Then open the meeting for RSVPs and save.

## How signing in works
- Members and the Secretary use the same login screen. The Secretary's sign-in opens the members' pages too. The members' one never opens the admin page.
- A sign-in lasts until the browser is closed, or 12 hours for members and 4 for the Secretary, whichever comes first. Some browsers keep it when they reopen their old tabs.
- **Sign out** is in the menu of every members' page.
- After 20 wrong tries (10 for the Secretary's login), that visitor waits up to 15 minutes. Nobody else is locked out.
- Forgotten passwords: change them in the Lambda settings. There is no reset email.

## How members' replies are protected
- A member's sign-in allows sending a reply, and opening or changing a reply with its booking code. It can't read the list.
- Every reply has a booking code, such as `K7M-4PX`. The device it was sent from remembers it. On any other device the member types their name and code. The Secretary can see each code on the RSVPs tab. Ten wrong codes for one reply pause it for 15 minutes.
- Bank transfer details are typed on the admin page and kept in `members/live/site-data.js`, behind the login. Never put them in this repository.

## After it is live
- Never use `aws s3 sync --delete`: it would delete the uploaded documents and `members/live/site-data.js`.
- Calendar changes are made on the admin page. `events.js` is only the fallback.
- A new Secretary: change `ADMIN_PASSWORD`. The old one stops working on the admin service straight away.
- Changing the members' password: change `MEMBER_PASSWORD`. Anyone already signed in can still open pages for up to 12 hours. To end every sign-in at once, change `SESSION_SECRET` too, in **both** places (Lambda and the CloudFront Function).

## Tests
`npm install`, then `npm test`.
