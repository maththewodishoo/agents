import { useRef, useState } from "react";
import type { Bootstrap, MediaView } from "../../shared";
import {
  api,
  errorMessage,
  formatBytes,
  formatRelative,
  useResource
} from "../api";
import type { Navigate } from "../types";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  Icon,
  InfoNote,
  Page,
  SectionHeader,
  toast
} from "../ui-bits";

type Tab = "image" | "voice" | "video" | "library";

export function MediaScreen({
  bootstrap,
  navigate
}: {
  bootstrap: Bootstrap;
  navigate: Navigate;
}) {
  const media = useResource<{ media: MediaView[] }>("/api/media");
  const [tab, setTab] = useState<Tab>("image");
  const [prompt, setPrompt] = useState(
    "A cinematic robot engineer in a neon studio, cyan and violet lighting"
  );
  const [speechText, setSpeechText] = useState(
    "Your AI engineering team is ready to build."
  );
  const [latestImage, setLatestImage] = useState<MediaView | null>(null);
  const [latestAudio, setLatestAudio] = useState<MediaView | null>(null);
  const [transcript, setTranscript] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const audioInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  const aiReady = bootstrap.capabilities.find(
    (capability) => capability.id === "workers-ai"
  )?.available;
  const storage = bootstrap.capabilities.find(
    (capability) => capability.id === "storage"
  );

  const generateImage = async () => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ media: MediaView }>("/api/media/generate", {
        method: "POST",
        body: JSON.stringify({ kind: "image", prompt, steps: 4 })
      });
      setLatestImage(result.media);
      await media.reload();
      toast("Image generated and stored.", "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const generateSpeech = async () => {
    if (!speechText.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ media: MediaView }>("/api/media/generate", {
        method: "POST",
        body: JSON.stringify({ kind: "speech", text: speechText })
      });
      setLatestAudio(result.media);
      await media.reload();
      toast("Speech generated.", "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const transcribe = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("audio", file);
      const result = await api<{ transcript: string }>(
        "/api/media/transcribe",
        {
          method: "POST",
          body: form
        }
      );
      setTranscript(result.transcript);
      await media.reload();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      await api("/api/media/upload", { method: "POST", body: form });
      await media.reload();
      toast("Upload saved to the media library.", "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/api/media/${id}`, { method: "DELETE" });
      await media.reload();
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  const images = (media.data?.media ?? []).filter(
    (item) => item.kind === "image"
  );
  const audio = (media.data?.media ?? []).filter(
    (item) => item.kind === "audio"
  );
  const videos = (media.data?.media ?? []).filter(
    (item) => item.kind === "video"
  );

  return (
    <Page
      title="Media Studio"
      subtitle="Real providers, real output"
      onBack={() => navigate("home")}
      right={
        <Badge tone={aiReady ? "ok" : "warn"}>
          {aiReady ? "Workers AI bound" : "AI off"}
        </Badge>
      }
    >
      <div className="tabbar" style={{ marginBottom: 12 }}>
        {(
          [
            ["image", "Image"],
            ["voice", "Voice"],
            ["video", "Video"],
            ["library", "Library"]
          ] as [Tab, string][]
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`tab ${tab === value ? "active" : ""}`}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {tab === "image" ? (
        <Card className="pad stack">
          <SectionHeader title="Text to image" icon="image" />
          <Field label="Prompt">
            <textarea
              className="textarea"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              maxLength={1000}
            />
          </Field>
          <div className="tiny">
            Model: <code>@cf/black-forest-labs/flux-1-schnell</code> with
            automatic fallback to Stable Diffusion XL. Both use the Workers AI
            free allowance.
          </div>
          <Button
            variant="primary"
            block
            loading={busy}
            onClick={generateImage}
          >
            <Icon name="sparkle" size={15} /> Generate image
          </Button>
          {latestImage ? (
            <div className="stack">
              <img
                src={latestImage.url}
                alt={latestImage.prompt}
                style={{ width: "100%", borderRadius: 14 }}
              />
              <div className="row between">
                <span className="tiny">
                  {latestImage.model.split("/").pop()} ·{" "}
                  {formatBytes(latestImage.bytes)}
                </span>
                <a className="btn small ghost" href={latestImage.url} download>
                  <Icon name="download" size={13} /> Download
                </a>
              </div>
            </div>
          ) : null}
          <InfoNote>
            Image-to-image and editing need a provider that supports them. This
            studio does not pretend flux-1-schnell can edit an existing image.
          </InfoNote>
        </Card>
      ) : null}

      {tab === "voice" ? (
        <div className="stack">
          <Card className="pad stack">
            <SectionHeader title="Text to speech" icon="volume" />
            <Field label="Text">
              <textarea
                className="textarea"
                value={speechText}
                onChange={(event) => setSpeechText(event.target.value)}
                maxLength={2000}
              />
            </Field>
            <Button
              variant="primary"
              block
              loading={busy}
              onClick={generateSpeech}
            >
              <Icon name="volume" size={15} /> Generate speech
            </Button>
            {latestAudio ? (
              /* oxlint-disable-next-line jsx-a11y/media-has-caption -- generated speech has no caption track */
              <audio controls src={latestAudio.url} style={{ width: "100%" }} />
            ) : null}
            <div className="tiny">
              Model: <code>@cf/myshell-ai/melotts</code>. Voice selection is not
              exposed by this model.
            </div>
          </Card>

          <Card className="pad stack">
            <SectionHeader title="Speech to text" icon="mic" />
            <input
              ref={audioInput}
              type="file"
              accept="audio/*"
              style={{ display: "none" }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void transcribe(file);
                event.target.value = "";
              }}
            />
            <Button
              block
              loading={busy}
              onClick={() => audioInput.current?.click()}
            >
              <Icon name="upload" size={15} /> Choose audio (max 20 MB)
            </Button>
            {transcript ? (
              <div className="info-note" style={{ whiteSpace: "pre-wrap" }}>
                {transcript}
              </div>
            ) : null}
            <div className="tiny">
              Model: <code>@cf/openai/whisper</code>. Audio is processed by your
              Cloudflare account and stored in the library.
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "video" ? (
        <div className="stack">
          <Card className="pad stack">
            <div className="row" style={{ gap: 9 }}>
              <Icon name="video" size={20} />
              <div className="title-md">Video generation is not available</div>
            </div>
            <div className="warn-note">
              Workers AI does not provide a text-to-video or image-to-video
              model. This studio will not invent one. To enable video you need a
              dedicated provider (for example Replicate, Runway or Google Veo)
              and a Worker route that calls it with your key.
            </div>
            <div className="tiny">
              Integration point: add the provider to <code>PROVIDERS</code> in{" "}
              <code>src/lib/ai.ts</code>, then implement the generation call in{" "}
              <code>src/lib/media.ts</code>. Uploads of existing video files
              still work in the library.
            </div>
            {videos.length > 0 ? (
              /* oxlint-disable-next-line jsx-a11y/media-has-caption -- user uploads carry no caption track */
              <video
                controls
                src={videos[0].url}
                style={{ width: "100%", borderRadius: 12 }}
              />
            ) : null}
          </Card>
        </div>
      ) : null}

      {tab === "library" ? (
        <div className="stack">
          <input
            ref={uploadInput}
            type="file"
            accept="image/*,audio/*,video/*"
            style={{ display: "none" }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
              event.target.value = "";
            }}
          />
          <Button
            block
            loading={busy}
            onClick={() => uploadInput.current?.click()}
          >
            <Icon name="upload" size={15} /> Upload a file
          </Button>
          <div className="tiny">
            Storage: {storage?.detail ?? "Unknown"} Files are private to this
            studio.
          </div>

          <SectionHeader title={`Images (${images.length})`} icon="image" />
          {images.length === 0 ? (
            <Card>
              <Empty icon="image" title="No images yet" />
            </Card>
          ) : (
            <div className="media-grid">
              {images.map((item) => (
                <div key={item.id} className="media-tile">
                  <img src={item.url} alt={item.prompt} loading="lazy" />
                  <div className="meta">
                    {formatBytes(item.bytes)} · {formatRelative(item.createdAt)}
                  </div>
                  <div
                    style={{
                      position: "absolute",
                      top: 4,
                      right: 4,
                      display: "flex",
                      gap: 2
                    }}
                  >
                    <a
                      className="icon-btn"
                      style={{ width: 26, height: 26 }}
                      href={item.url}
                      download
                      aria-label="Download"
                    >
                      <Icon name="download" size={12} />
                    </a>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 26, height: 26 }}
                      aria-label="Delete media"
                      onClick={() => void remove(item.id)}
                    >
                      <Icon name="trash" size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <SectionHeader title={`Audio (${audio.length})`} icon="volume" />
          {audio.length === 0 ? (
            <Card>
              <Empty icon="volume" title="No audio yet" />
            </Card>
          ) : (
            audio.map((item) => (
              <Card key={item.id} className="pad stack">
                {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- generated speech has no caption track */}
                <audio controls src={item.url} style={{ width: "100%" }} />
                <div className="row between">
                  <span className="tiny">
                    {item.model} · {formatBytes(item.bytes)} ·{" "}
                    {formatRelative(item.createdAt)}
                  </span>
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => void remove(item.id)}
                  >
                    <Icon name="trash" size={12} /> Delete
                  </Button>
                </div>
              </Card>
            ))
          )}
        </div>
      ) : null}
    </Page>
  );
}
