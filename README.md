# Golf Scorecard

A golf scoring web app for your phone. It finds the course you are at, loads each hole's par, distance and stroke index, and keeps every round you play.

## What it does

- Finds nearby courses by GPS, or by club name, town or postcode
- Shows par, distance, stroke index and the shape of each hole, with your live distance to the green
- Scores up to four players, with putts for you and Stableford points from handicaps
- Keeps past rounds, with best and average scores for each course
- Exports a backup file, or a CSV for a spreadsheet
- Works without signal once a course has been opened

## Put it on your phone

Open the site, then:

- iPhone: Safari, Share, Add to Home Screen
- Android: Chrome menu, Add to Home screen

On iPhone, do this before your first round. Safari can delete a website's saved data after a week without a visit, and home screen apps are not treated that way. The home screen app keeps its own data, so rounds saved in the Safari tab do not carry over.

## Where the course data comes from

Courses come from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, under the ODbL licence. Volunteers add it, so coverage varies:

- If a club has mapped card distances, the app uses them. Otherwise it measures the hole on the map, which can differ from the card.
- Missing pars are estimated from hole length and shaded until you check them.
- If a course has no holes mapped, you type the card in once and it is saved.

**Edit course** corrects any figure on your phone.

Lookups use the community servers at overpass.private.coffee, then overpass-api.de if the first is busy, and nominatim.openstreetmap.org, then photon.komoot.io, for name searches. They are for light personal use. If many people start using this app, move it to a paid or self-hosted Overpass server by changing `SERVERS` in `api.js` and the `connect-src` line in `index.html`.

## Privacy

Rounds are stored in your browser and nowhere else. Finding courses sends your location or search text to the servers above.

## Run it locally

There is nothing to build.

```
npm start    # serves on http://localhost:8080
npm test     # needs Node 20 or later
```

Location only works on `https` addresses and `localhost`.
