# `.devcontainer/`

Running Meridian in a GitHub Codespace, on a port anyone can reach.

```
Code ▾ → Codespaces → Create codespace on <branch>
```

That is the whole procedure. The container installs dependencies, starts
`npm run dev`, and forwards port 5173 with **public** visibility, so the URL
VS Code offers — `https://<codespace-name>-5173.app.github.dev` — opens for
anyone you send it to, signed in to GitHub or not.

No configuration and no credentials. Every figure on screen comes from a public
upstream that charges nothing and asks for no account, and the parts that would
need one degrade instead: accounts run on the in-memory driver, chatter history
reports that it has collected none, and with no Stripe keys nothing is gated at
all. See [.env.example](../.env.example) for what setting any of that would
change.

## Why this is not GitHub Pages

Pages serves static files. Meridian is `ssr = false` but it is *not* static:
none of Cboe, Nasdaq, CNN or Stocktwits sends CORS headers, and CNN rejects any
request carrying an `Origin` outright, so the browser cannot read one of them.
`src/routes/api/` is the only thing that can, which means the app needs a Node
process wherever it runs. On Pages you would get the shell with every panel
showing a feed error — a build that looks deployed and answers nothing.

A Codespace is a Node process. That is the entire reason it is the mechanism
here.

## What "public" actually means

The forwarded port has no sign-in in front of it. Anyone with the URL gets the
terminal, and gets `/api/*` with it — which is a server that will make real
requests to real upstreams for as long as they care to ask. There is no rate
limit on the public half of the API, because until now it has never been
reachable by anyone who was not already running it.

So: share the URL with people, not with the internet. Stopping the codespace
takes the URL down; deleting it takes it down permanently. To drop back to
private without touching the config:

```bash
gh codespace ports visibility 5173:private
```

Some organisations disable public forwarding by policy. When they do, the
`visibility` key in [devcontainer.json](devcontainer.json) is ignored and the
port stays private — the URL still works, but only for you, in a browser signed
in to your GitHub account. Nothing errors; it just is not shared. The same
command with `:public` is the manual version, and will tell you if policy is
what is refusing.

Two things this deliberately is not: it is not a deployment — a codespace stops
on idle and the URL dies with it — and it is not a place to put real credentials,
because a public port and a `.env` holding a Stripe secret key are a bad pair.
For something durable, `deploy/` puts the same app on Cloud Run with a stable
hostname and Secret Manager behind it.

## The two Vite settings this needs

In [vite.config.ts](../vite.config.ts), both behind `process.env.CODESPACES` so
a local `npm run dev` is untouched:

- **`allowedHosts: ['.app.github.dev']`** — Vite refuses a `Host` header it does
  not know, which is its DNS-rebinding defence. The forwarded hostname is not
  localhost, so without this the page answers `Blocked request` and nothing
  else. Naming the one domain keeps the defence; `allowedHosts: true` would
  throw it away.
- **`hmr.clientPort: 443`** — hot reload advertises the socket on `server.port`,
  but from the browser's side of the tunnel nothing is listening on 5173. 443 is
  where the forward terminates. Without it the app loads fine and simply never
  hot-reloads, which is the confusing failure rather than the loud one.

`host: true` is there so Vite binds `0.0.0.0` and the forwarder can see it.
