# eMage

Turns a story (Hindi, Hinglish or English) into a storyboard: it finds the characters, makes a portrait of each one, splits the story into scenes and makes a picture for every scene. The portraits are used as references, so that the faces stay the same.

## Start

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm run dev
```

Then open http://localhost:3000.

## Free pictures

eMage uses [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/). It gives every account 10,000 units ("neurons") a day for free and needs no card. The free amount starts anew at 00:00 UTC, which is 5:30 in the morning in India.

1. Open [Workers AI in the Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/ai/workers-ai) and sign up.
2. Choose **Use REST API**, then **Create a Workers AI API Token**.
3. Make a file `.env.local` in this folder:

```
CLOUDFLARE_ACCOUNT_ID=your account ID
CLOUDFLARE_API_TOKEN=your token
```

| Quality | Model | Size | Free per day, about |
|---|---|---|---|
| Fast | FLUX.2 klein 4B | 1360 x 768 | 85 to 95 pictures |
| Best | FLUX.2 klein 9B | 1920 x 1088 | 6 pictures |

Both share the same free amount. The numbers follow the price list of December 2026. The story itself is read by Gemma 4 and costs very little.

The key stays in the server part (`server/api.ts`) and never reaches the browser. Do not commit `.env.local`; git ignores it already.

## Your own server

Choose **My server** in the settings to use your own Diffusers server. eMage sends a POST with `prompt`, `negative_prompt`, `aspect`, `steps`, `guidance`, `count` and `seed`, and expects:

```json
{ "status": "ok", "results": [{ "index": 1, "seed": 123, "data_url": "data:image/png;base64,..." }] }
```

## Good to know

- Stories and pictures are saved in this browser (IndexedDB). Another browser or computer does not have them.
- The app needs `npm run dev` or `npm run preview`. A purely static host such as GitHub Pages cannot hide the key, so the free pictures do not work there.

Made by [Shivam Singh](https://github.com/cvmijg)
