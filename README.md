# Golf Scorecard

A golf scoring web app for your phone. It finds the course you are at, loads each hole's par, distance and stroke index, and keeps every round you play.

## What it does

- Finds nearby courses by GPS, or by club name, town or postcode
- Shows par, distance, stroke index and the shape of each hole, with your live distance to the green
- Shows the weather for your tee time and saves it with the round
- Suggests a club for each shot from your own distances, the wind and the temperature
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

## Weather and club suggestions

Weather comes from [Open-Meteo](https://open-meteo.com/) (CC BY 4.0, free for non-commercial use), up to 15 days ahead.

Set your distances under Settings, Your clubs. Each suggestion starts from the hole's length, or from your GPS position once you leave the tee, then adjusts it:

- 1% longer for each mph of headwind, 0.5% shorter for each mph of tailwind
- About 1% longer for every 5°C below 15°C, and shorter above it

It then picks the club closest to that distance. It knows nothing about slopes, bunkers, water, trees or your lie. Those rules live in `caddie.js`.

Rule 4.3a of golf allows distances and weather forecasts during a round, but not club recommendations or "plays like" distances. For a competition, or any round that counts for handicap, turn club suggestions off when you start the round.

## Privacy

Rounds are stored in your browser and nowhere else. Finding courses sends your location or search text to the servers above, and weather requests send the course's position to Open-Meteo.

## Run it locally

There is nothing to build.

```
npm start    # serves on http://localhost:8080
npm test     # needs Node 20 or later
```

Location only works on `https` addresses and `localhost`.
