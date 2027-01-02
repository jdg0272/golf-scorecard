# Golf Scorecard

A golf scoring web app for your phone. It finds the course you are at, loads each hole's par, distance and stroke index, and keeps every round you play.

## What it does

- Finds nearby courses by GPS, or by club name, town or postcode
- Shows par, distance, stroke index and the shape of each hole, with live distances to the front, middle and back of the green
- Draws bunkers and water, and lists how far they are
- Measures to any point you tap on the hole map, and from there to the green
- Shows the weather for your tee time and saves it with the round
- Suggests a club for each shot from your own distances, the wind, temperature, slope and hazards
- Measures your shots by GPS and learns how far you hit each club
- Scores up to four players, with putts for you and Stableford points from handicaps
- Adds people you have played with before in one tap, with their last handicap
- Names each score, such as birdie or bogey, and counts them on the scorecard
- Reminds you to start a golf workout on your Apple Watch when you start a round
- Fits the whole scorecard on one screen, and shares it as a picture
- Keeps past rounds, with best and average scores for each course
- Backs up to a private GitHub repository after each round
- Exports a backup file, or a CSV for a spreadsheet
- Opens with a short animation, which you can tap to skip
- Keeps the keyboard closed when it opens, until you tap a box to type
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

- One yard longer for each yard uphill, one shorter for each yard downhill

It then picks the club closest to that distance. When the green is out of reach, it takes a shorter club if the longest would finish in a mapped bunker or pond.

Heights come from a 90 m grid (Copernicus GLO-90, through Open-Meteo), so small rises are missed and the figure is approximate. The app knows nothing about trees, out of bounds or your lie. Those rules live in `caddie.js`.

Rule 4.3a of golf allows distances and weather forecasts during a round, but not club recommendations or "plays like" distances. For a competition, or any round that counts for handicap, turn club suggestions off when you start the round.

## Measuring to a point on the map

Tap the hole map to drop a marker. The app shows how far it is to the marker, then from the marker to the green. It measures from you once you are out on the hole, otherwise from the tee, always in a straight line. Tap the marker to clear it, or change hole. The map is small, so treat the figure as a guide: a finger's width can be 10 yards or more on a long hole. It needs a mapped hole.

## Playing partners

When you start a round, the eight people you played with most recently appear as buttons. Tap to add someone with the handicap they last had, and tap again to take them out. The names come from your saved rounds, so deleting every round with a person removes their button.

## Measuring shots

On a hole, pick the club, tap **Hit from here**, then **At my ball** when you get there. It needs a GPS fix within 20 m. Each distance is converted to a calm, level, mild day. After five shots with a club in finished rounds, suggestions use your typical distance, ignoring mishits. Measure full shots only.

## Apple Watch reminder

On the day you play, the hole screen reminds you to start a golf workout until you tap **Done**. It is only a reminder: the app does not connect to the Watch and cannot tell whether a workout is running. Turn it off under Settings.

## Sharing a scorecard

The scorecard shows every hole, total and count on one screen, sized to your phone. Tap a hole to open it. **Share picture** makes an image of the card and opens your phone's share menu, so you can send it to the people you played with. If the browser cannot share pictures, it downloads the image instead. A normal screenshot works too.

On a very small screen, or a round with a lot of measured shots, the text shrinks slightly to fit. If it would become too small to read, the page scrolls.

## Automatic backup

Under Settings, Backup and restore, connect a **private** repository with a fine-grained GitHub access key that covers only that repository, with Contents: Read and write. The app writes `rounds.json` there whenever a finished round, your clubs or a corrected course changes, and merges changes from your other devices. Deleting a round deletes it everywhere; the repository's history still has the old version.

The key is kept in the browser's local storage and is never included in a backup. Other GitHub Pages sites under the same account share that storage, so do not host code you do not trust there.

## Privacy

Rounds are stored in your browser and, if you connect it, your private backup repository. Finding courses sends your location or search text to the servers above, and weather and height requests send the course's position to Open-Meteo.

Scorecard pictures are made on your phone and go only where you send them. They show everything on the scorecard: players' names, scores and handicaps, the course, date and weather, and your putts and measured shots.

## Run it locally

There is nothing to build.

```
npm start    # serves on http://localhost:8080
npm test     # needs Node 20 or later
```

Location only works on `https` addresses and `localhost`.
