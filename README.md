# BirdNET Birds Card for Home Assistant

A dashboard card that shows the birds [BirdNET-Go](https://github.com/tphakala/birdnet-go) has heard
recently: the latest one large, with a photo and description from Wikipedia, and the few before it as a list.
It updates on its own whenever BirdNET-Go hears a new bird.

![BirdNET Birds Card showing the latest bird with a Wikipedia photo and description, and the previous four birds as a list](images/card.png)

- Works with every BirdNET-Go audio stream (camera, microphone, …), and shows which one heard each bird
- Photos and descriptions from Wikipedia, in your language, looked up by scientific name
- Adjustable minimum confidence, optionally from a slider on your dashboard
- Hide species you don't want listed (BirdNET also hears some frogs and mammals)
- Optional buttons linking to your BirdNET-Go page or your own public bird page
- Set up entirely in the card's visual editor: no YAML, templates or file editing

## What you need

- Home Assistant 2024.10 or newer
- [BirdNET-Go](https://github.com/tphakala/birdnet-go) running somewhere on your network
- An MQTT broker that Home Assistant uses, for example the **Mosquitto broker** add-on, with the
  **MQTT** integration set up in Home Assistant
- [HACS](https://hacs.xyz) (recommended), or the ability to copy one file into your Home Assistant `www` folder

## A microphone for BirdNET-Go

Any audio source BirdNET-Go can read works, such as a security camera's audio stream. For better results, a
dedicated outdoor microphone helps a lot: camera microphones pick up wind, waves and traffic.

[**BirdNETMic**](https://github.com/Sukecz/esp32-birdnet-mic) by @Sukecz is an open-source firmware that turns
a small Seeed XIAO ESP32 board and an I2S or PDM microphone into a Wi-Fi microphone that BirdNET-Go connects to
over RTSP. It has a web flasher, a settings page and wiring diagrams. In BirdNET-Go, add it under
**Settings → Audio → Streams** with the address shown on the microphone's own page, for example
`rtsp://<microphone IP address>:8554/audio1`.

Tips from running one outdoors:

- On the microphone's settings page, choose the right **Microphone format** for your board (e.g. *Philips I2S*
  for an ICS-43434 or INMP441), set the **high-pass filter** to about 150 Hz, and turn **noise reduction off**.
  BirdNET identifies birds better from unprocessed audio, and a high cut-off removes the lower parts of many calls.
- Give the microphone a fixed IP address in your router, so BirdNET-Go's stream address keeps working.
- If the microphone's *Stream health* shows climbing **TCP stalls** or **buffer drops**, the Wi-Fi link can't
  keep up. The XIAO ESP32-C5 can use 5 GHz Wi-Fi, which is often far less crowded than 2.4 GHz.
- Protect it from wind and rain: the sound opening facing down, foam plus a furry windscreen, and shelter from
  direct wind.

**Enclosure:** a ready-made printable housing for a XIAO ESP32 with an ICS-43434 microphone is the
[Birdnet-go esp32 microphone housing](https://makerworld.com/en/models/2652748-birdnet-go-esp32-microphone-housing)
by user_751164166 on MakerWorld (download and print it from there; its licence doesn't allow re-sharing the
files). An enclosure of our own, with carriers for both round and rectangular microphone boards, will be added
to this repository once it has been printed and tested.

## 1. Connect BirdNET-Go to Home Assistant

BirdNET-Go publishes its detections over MQTT, and Home Assistant creates the sensors for you.

1. **Create a login for BirdNET-Go** (Mosquitto add-on users): in Home Assistant go to
   **Settings → People → Users → Add user**, name it e.g. `birdnet`, leave *Administrator* off, and turn on
   *Can only log in from the local network*. Any Home Assistant user can log in to the Mosquitto add-on.
2. **In BirdNET-Go**, open **Settings → Integrations → MQTT** and set:

   | Setting | Value |
   |---|---|
   | Enable MQTT Integration | On |
   | MQTT Broker | `tcp://<your Home Assistant IP address>:1883` |
   | MQTT Topic | `birdnet` |
   | Username / Password | the login from step 1 |
   | Enable Home Assistant MQTT Discovery | **On** |

   Don't use `localhost` for the broker if BirdNET-Go runs in Docker: inside the container, localhost is the
   container itself.
3. Click **Save Changes** first, then **Test MQTT Connection**. The test uses the saved settings, so testing
   before saving tests the old values.
4. In Home Assistant, a **BirdNET-Go** device appears under **Settings → Devices & services → MQTT**, with three
   sensors per audio stream: *Last Species*, *Scientific Name* and *Confidence*.

## 2. Install the card

### With HACS (recommended)

1. In HACS, open the menu (⋮) → **Custom repositories**.
2. Add `https://github.com/jasipsw/ha-birdnet-birds-card` with type **Dashboard**.
3. Search for **BirdNET Birds Card**, open it and click **Download**.
4. Reload the browser page when HACS asks.

HACS adds the card to your dashboard resources and tells you about future updates.

### Manually

1. Download [`dist/birdnet-birds-card.js`](https://github.com/jasipsw/ha-birdnet-birds-card/raw/main/dist/birdnet-birds-card.js)
   (or the same file from the [latest release](https://github.com/jasipsw/ha-birdnet-birds-card/releases)).
2. Copy it into the `www` folder in your Home Assistant configuration folder (create `www` if it doesn't exist).
   If you just created the folder, restart Home Assistant.
3. Go to **Settings → Dashboards → ⋮ → Resources → Add resource**, enter
   `/local/birdnet-birds-card.js?v=1.0.0`, choose **JavaScript module** and click **Create**.
   (If you don't see *Resources*, turn on *Advanced mode* in your user profile.)
4. When you update the file later, change `?v=1.0.0` to the new version so browsers load the new file.

## 3. Add a Birds dashboard

The quickest way is a dashboard of its own, with the card on one tab and the settings on another.

1. **Settings → Dashboards → Add dashboard → New dashboard from scratch**. Call it `Birds` and pick the
   `mdi:bird` icon.
2. Open the new dashboard, click the pencil (✏️) → ⋮ → **Raw configuration editor**.
3. Replace everything with the contents of [`examples/birds-dashboard.yaml`](examples/birds-dashboard.yaml)
   and click **Save**.
4. Go to the **Birds** tab. The card tells you if anything is still missing:
   - *No BirdNET-Go sensors found*: step 1 isn't finished yet.
   - *The minimum-confidence slider doesn't exist yet*: click **Create it** (administrators only), or create a
     **Number** helper named `BirdNET minimum confidence` (0–100, %) under **Settings → Devices & services →
     Helpers**.
5. Click the card's pencil to open its **visual editor** and make it yours: title, how many birds to show,
   species to hide, Wikipedia language, and your own link buttons.

Prefer to add the card to an existing dashboard? Click **Add card**, search for **BirdNET birds** and fill in
the editor. Without a slider helper, use *Fixed minimum confidence* instead.

## Card options

Everything below can be set in the visual editor. In YAML:

```yaml
type: custom:birdnet-birds-card
title: Recent birds
count: 5                        # birds shown: the latest large, the rest as a list
hours: 48                       # how far back to look
threshold_entity: input_number.birdnet_minimum_confidence   # optional slider helper (0–100 %)
threshold: 70                   # fixed minimum confidence, used when no threshold_entity is set
exclude:                        # species never shown (common or scientific name)
  - Harbor Seal
entities: []                    # BirdNET-Go "Last Species" sensors; empty = every stream
wiki_language: en               # Wikipedia language: en, de, fr, nl, …
link: https://example.com/birds # optional button, e.g. your public bird page
link_text: All birds
birdnet_link: http://192.168.1.20:8080/   # optional button to your BirdNET-Go page
birdnet_link_text: BirdNET-Go
```

| Option | Default | What it does |
|---|---|---|
| `title` | `Recent birds` | Card heading |
| `count` | `5` | Number of birds shown in total |
| `hours` | `48` | How far back in Home Assistant's history to look |
| `threshold_entity` | none | Number helper holding the minimum confidence (%), so it can be changed from a dashboard |
| `threshold` | `0` | Fixed minimum confidence (%), used when `threshold_entity` isn't set. `0` shows everything |
| `exclude` | none | Species never shown |
| `entities` | all | Which BirdNET-Go streams to include |
| `wiki_language` | `en` | Wikipedia language for photos and descriptions |
| `link`, `link_text` | hidden | Optional link button |
| `birdnet_link`, `birdnet_link_text` | hidden | Optional button to the BirdNET-Go web interface |

## How it works

- The card reads the BirdNET-Go sensors and their history from Home Assistant's recorder, so it needs nothing
  besides the sensors. Each species is listed once, at its most recent detection.
- When the same species is heard again right away, the sensors don't change, so the time shown is when the
  species last *became* the latest detection.
- Detections below the minimum confidence are left out. Detections without a recorded confidence are kept.
- Wikipedia is looked up by scientific name first (this finds the right article reliably), then by common name.
  Results are cached in the browser for 30 days, so Wikipedia isn't asked on every refresh.
- Photos are shown whole, never cropped. Any spare space is filled with a blurred copy of the photo.
- The minimum confidence only affects this card. It doesn't change what BirdNET-Go records.

## Troubleshooting

| Symptom | Fix |
|---|---|
| *No BirdNET-Go sensors found* | Check BirdNET-Go's MQTT test passes and *Home Assistant MQTT Discovery* is on. Look for the BirdNET-Go device under the MQTT integration |
| MQTT test: `dial tcp [::1]:1883: connection refused` | The broker is set to `localhost`, or the settings weren't saved before testing |
| MQTT test fails at authentication | Check the username and password, and that the user exists in Home Assistant |
| *Custom element doesn't exist: birdnet-birds-card* | The resource isn't loaded. Check **Settings → Dashboards → Resources**, then hard-refresh the browser (Ctrl+F5) |
| Card doesn't change after an update | Hard-refresh the browser. In the companion app: **Settings → Companion app → Debugging → Reset frontend cache** |
| A bird has no photo | Wikipedia has no article or photo for that name. The card shows a bird icon instead |
| The BirdNET-Go button doesn't work away from home | It links to an address on your home network. Leave `birdnet_link` empty if the dashboard is used from outside |

## Credits

- Bird identification by [BirdNET](https://birdnet.cornell.edu/) (K. Lisa Yang Center for Conservation
  Bioacoustics, Cornell Lab of Ornithology, and Chemnitz University of Technology), run locally by
  [BirdNET-Go](https://github.com/tphakala/birdnet-go)
- Wi-Fi microphone firmware: [BirdNETMic](https://github.com/Sukecz/esp32-birdnet-mic) by @Sukecz (MIT licence)
- Photos and descriptions from [Wikipedia](https://www.wikipedia.org/), under their respective licences
  (each one links to its article)

## Licence

MIT. See [LICENSE](LICENSE).
