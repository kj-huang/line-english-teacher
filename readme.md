# Line English Teacher

A LINE chatbot that helps you practise spoken English. Send it a voice message and it will:

1. transcribe what you said (OpenAI Whisper),
2. correct and improve the sentence (OpenAI chat model),
3. reply with the original and improved text, plus a spoken version of the improved sentence.

## Prerequisites

- Node.js 22 or newer
- ffmpeg (which includes ffprobe) on the `PATH`
- A LINE Messaging API channel (channel secret and channel access token)
- An OpenAI API key
- A public **HTTPS** URL for the server (LINE only delivers webhooks to, and plays audio from, HTTPS)
- For deployment: a host with Docker, docker-compose and Git

## Configuration

Create a `.env` file in the project directory. It is ignored by Git and by the Docker build, so it never ends up in the repository or in an image.

```
LINE_CHANNEL_ACCESS_TOKEN="" # LINE channel access token
LINE_CHANNEL_SECRET=""       # LINE channel secret, used to verify webhook signatures
OPENAI_API_KEY=""            # OpenAI API key
WEB_HOST=""                  # Public HTTPS URL of this server, e.g. https://bot.example.com
MY_ACCOUNT=""                # Optional: your LINE user ID, exempt from the daily limit
```

The server refuses to start when one of the first four is missing.

Optional settings:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `DAILY_REQUEST_LIMIT` | `1` | Voice messages each user may send per day |
| `MAX_AUDIO_SECONDS` | `300` | Longest recording that is accepted |
| `MAX_AUDIO_BYTES` | `20971520` | Largest recording that is downloaded |
| `AUDIO_TTL_SECONDS` | `600` | How long a spoken reply stays downloadable |
| `OPENAI_CHAT_MODEL` | `gpt-3.5-turbo` | Model that corrects the sentence |
| `OPENAI_TRANSCRIBE_MODEL` | `whisper-1` | Model that transcribes the recording |

## Run locally

```
npm install
npm run dev     # restarts on changes
npm start       # plain node
```

On Ubuntu, install ffmpeg with `sudo apt install ffmpeg`.

## Tests

```
npm test        # unit and HTTP tests (the ffmpeg tests are skipped when ffmpeg is missing)
npm run lint
```

## Run with Docker

The compose file expects the `.env` file next to it and an existing Docker network called `shared_network` (create it once with `docker network create shared_network`).

```
docker-compose up -d --build
curl http://localhost:3000/health
```

`smoketest.sh` does the same and fails when the server does not come up.

The container runs as an unprivileged user on a read-only file system. `.env` is mounted into it read-only, so the file must be readable by uid 1000 (`chmod 644 .env`).

## Set up the LINE webhook

1. In the [LINE Developers Console](https://developers.line.biz/console/), create a Messaging API channel and copy the channel secret and channel access token into `.env`.
2. Set the webhook URL to `https://<your-host>/webhook` and enable "Use webhook".
3. Add the bot as a friend and send it a voice message.

## Deployment

Pushing to `main` runs the tests and then deploys over SSH (`.github/workflows/ci.yml`). The workflow needs these repository secrets:

```
AWS_PROD_HOST: the public DNS of your AWS instance
AWS_USERNAME: the username used to log in to your AWS instance (usually ubuntu)
AWS_PROD_PEM: the contents of your AWS key pair file
```

The instance needs a clone of this repository in `/home/ubuntu/line-english-teacher` containing the `.env` file.

## Security notes

- `/webhook` only accepts requests carrying a valid `X-Line-Signature`, so only LINE can trigger transcriptions and replies.
- Spoken replies are served from `/public/<random name>.mp3`. The name is unguessable and the file is deleted after `AUDIO_TTL_SECONDS`.
- Each LINE user is limited to `DAILY_REQUEST_LIMIT` voice messages per day. The counter lives in memory and resets when the server restarts.
- Put the server behind a TLS-terminating reverse proxy; it speaks plain HTTP itself.
