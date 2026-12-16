# NY Sports Bar vote counter

Counts the fan votes shown on nysportsbar.com. The site itself is on the `main` branch and is hosted on GitHub Pages.
This branch holds only the counter, so Netlify (project `nysportsbar-votes`) publishes only when the counter changes.

- `GET /vote?id=<poll id>` → `{ "counts": { "<option id>": 12 } }`
- `POST /vote` `{ "id", "choice", "voter" }` → the same, after adding the vote

Polls come from https://www.nysportsbar.com/data/polls.json, so a new question needs no change here.
Stored per vote: the poll, the choice and a random ID made by the voter's browser. No names, emails or IP addresses.
The `test` poll is for checking that the counter works; its votes never show on the site.
