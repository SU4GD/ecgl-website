# Secretary's admin and Meeting RSVP: the Amazon part

This folder is server code. **Never upload it to the website bucket.** No passwords belong in this folder: this repository is public.

One function serves both pages: `members/secretary.html` (admin) and `members/dining.html` (Meeting RSVP). Until it is set up, both run as a preview: changes stay in the visitor's own browser.

## What it needs (in the Lodge's own AWS account, region eu-west-2)

1. **The website bucket and CloudFront password script** from the hosting move plan. Do these first: they are what keeps `/members/` private, including uploaded documents.
2. **DynamoDB table** `ecgl-lodge`. Partition key `pk` (String), sort key `sk` (String), on-demand. Turn on point-in-time recovery (backups).
3. **Lambda function** `ecgl-secretary-admin`, Node.js 22 or newer. Paste in `index.mjs`, click Deploy. Timeout: 30 seconds. Settings (environment variables):

   | Name | Value |
   |---|---|
   | `ADMIN_PASSWORD` | the Secretary's password, 12 characters or more, different from the members' one |
   | `SESSION_SECRET` | 40 or more random characters |
   | `TABLE` | `ecgl-lodge` |
   | `WEBSITE_BUCKET` | the website bucket's name |
   | `SITE_ORIGIN` | the site's address, e.g. `https://www.ecgl.org.uk`, no slash at the end |

4. **Permissions** for the function's role (replace ACCOUNT and BUCKET):

   ```json
   { "Version": "2012-10-17", "Statement": [
     { "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query"], "Resource": "arn:aws:dynamodb:eu-west-2:ACCOUNT:table/ecgl-lodge" },
     { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": ["arn:aws:s3:::BUCKET/members/documents/doc_*", "arn:aws:s3:::BUCKET/members/live/site-data.js"] }
   ] }
   ```

5. **Function URL**: auth type NONE (the function checks the password itself). Leave the CORS box **unticked**: the code handles it.
6. **Bucket CORS** (lets the Secretary's browser send PDFs to the bucket): allow method `PUT` and header `content-type` from the site's address.
7. Put the Function URL in `members/live-data.js` (`ECGL_ADMIN_API`) and upload that file. The first sign-in copies the calendar over from `events.js`.
8. The Secretary signs in, opens the meeting for RSVPs and saves. That also writes the members' pass the RSVP page needs (see below), so do this before telling members about it.

## How members' replies are protected
- No second sign-in. Each save on the admin page writes a "members' pass" into `members/live/site-data.js`, which sits behind the members' password. The RSVP page shows that pass when it sends a reply.
- The pass only allows sending a reply, and opening or changing a reply with its booking code. It can't read the list.
- Every reply has a booking code, such as `K7M-4PX`. The device it was sent from remembers it. On any other device the member types their name and code. The Secretary can see each code on the RSVPs tab. Ten wrong codes for one reply pause it for 15 minutes.
- To cancel the pass (for example, if it has been shared outside the Lodge), change `SESSION_SECRET`, then sign in to the admin page and save any meeting.
- Bank transfer details are typed on the admin page and also go in `site-data.js`. Never put them in this repository.

## After it is live
- Never use `aws s3 sync --delete`: it would delete the uploaded documents and `members/live/site-data.js`.
- Calendar changes are made on the admin page. `events.js` is only the fallback.
- A new Secretary: change `ADMIN_PASSWORD`. Everyone is signed out straight away.

## Tests
`npm install`, then `npm test`.
