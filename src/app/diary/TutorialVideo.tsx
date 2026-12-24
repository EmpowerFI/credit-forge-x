import { tr } from "../i18n";
import { useId } from "react";
import { Card, CardTitle } from "./ui";

// A narrated tutorial in a card: the square player with Portuguese captions on
// by default, and the transcript below. The videos are made with Remotion and a
// local Piper voice (pt_BR-faber); each one's captions and transcript come from
// its project's lines.json.

export default function TutorialVideo({ src, title, transcript, burnedCaptions }: {
  /** Path without extension: `${src}.mp4`, `.jpg` (poster) and `.pt.vtt` sit side by side. */
  src: string;
  /** The captions are drawn in the video itself, so there is no .vtt track to add. */
  burnedCaptions?: boolean;
  title: { en: string; pt: string };
  transcript: string[];
}) {
  const id = useId();
  return (
    <Card labelledBy={`${id}-t`}>
      <CardTitle id={`${id}-t`}>{tr(title)}</CardTitle>
      <video className="aspect-square w-full rounded-lg border border-border bg-secondary" controls playsInline preload="none"
        poster={`${src}.jpg`} width={1080} height={1080}
        aria-label={tr({ en: `Video: ${title.en}`, pt: `Vídeo: ${title.pt}` })}>
        <source src={`${src}.mp4`} type="video/mp4" />
        {!burnedCaptions && <track kind="captions" src={`${src}.pt.vtt`} srcLang="pt" label="Português" default />}
      </video>
      <details className="text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {tr({ en: "Read the transcript (Portuguese)", pt: "Ler o texto do vídeo" })}
        </summary>
        <div className="space-y-2 pt-1">
          {transcript.map((t) => <p key={t}>{t}</p>)}
        </div>
      </details>
    </Card>
  );
}
