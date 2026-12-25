// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { JournalActions } from "./shared";


import { ProjectsToCv } from "./CareerExtras";
export function CvPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  const [profile, setProfile] = useState({
    summary: "",
    experience: "",
    skills: "",
    education: "",
    readiness: "Drafting",
  });
  const [changedAt, setChangedAt] = useState<string | null>(null);
  const auth = useAuth();
  useMongoJournalScope({
    scope: "cv",
    payload: { profile, changedAt },
    hydrate: payload => {
      if (payload.profile && typeof payload.profile === "object")
        setProfile(current => ({
          ...current,
          ...(payload.profile as Partial<typeof profile>),
        }));
      if (typeof payload.changedAt === "string") setChangedAt(payload.changedAt);
    },
  });
  function update<Key extends keyof typeof profile>(
    key: Key,
    value: (typeof profile)[Key]
  ) {
    setProfile(current => ({ ...current, [key]: value }));
    setChangedAt(new Date().toISOString());
  }
  const wordCount = [profile.summary, profile.experience, profile.skills, profile.education]
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
  const hasContent = wordCount > 0;
  function outlineText() {
    const section = (title: string, text: string) =>
      text.trim() ? `## ${title}\n${text.trim()}\n` : "";
    return [
      "# CV outline",
      `Readiness: ${profile.readiness}`,
      "",
      section("Profile summary", profile.summary),
      section("Experience", profile.experience),
      section("Skills", profile.skills),
      section("Education & learning", profile.education),
    ]
      .filter(Boolean)
      .join("\n")
      .trim() + "\n";
  }
  async function copyOutline() {
    try {
      await navigator.clipboard.writeText(outlineText());
      toast("CV outline copied as text");
    } catch {
      toast("Couldn’t reach the clipboard — use Download instead");
    }
  }
  function downloadOutline() {
    const url = URL.createObjectURL(
      new Blob([outlineText()], { type: "text/markdown;charset=utf-8" })
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `cv-outline-${sleepDateInputValue(new Date())}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast("CV outline downloaded");
  }
  function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }
  const formatWhen = (value: string) =>
    new Date(value).toLocaleString([], {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  return (
    <section className="journal-spread cv-spread glass-scope" aria-labelledby="cv-title">
      <div className="spread-page cv-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · career · CV</p>
        <h2 id="cv-title">
          Tell your story
          <br />
          <em>with quiet clarity.</em>
        </h2>
        <p className="page-intro">
          Shape a private CV outline around your strengths, evidence, and
          education. It is never published or submitted anywhere; copy or
          download it when you want to use it.
        </p>
      </div>
      <div className="spread-page cv-page">
        <ProjectsToCv
          experience={profile.experience}
          onAppend={line =>
            update("experience", profile.experience.trim() ? `${profile.experience.trimEnd()}\n${line}` : line)
          }
        />
        <form className="cv-form" onSubmit={saveProfile}>
          <label>
            Profile summary
            <textarea
              value={profile.summary}
              onChange={event => update("summary", event.target.value)}
              placeholder="The work you want to be known for"
              rows={4}
            />
          </label>
          <label>
            Experience evidence
            <textarea
              value={profile.experience}
              onChange={event => update("experience", event.target.value)}
              placeholder="Role, project, impact, or responsibility — one per line"
              rows={4}
            />
          </label>
          <label>
            Skills
            <textarea
              value={profile.skills}
              onChange={event => update("skills", event.target.value)}
              placeholder="Tools, strengths, or capabilities"
              rows={3}
            />
          </label>
          <label>
            Education & learning
            <textarea
              value={profile.education}
              onChange={event => update("education", event.target.value)}
              placeholder="Programme, course, credential, or study focus"
              rows={3}
            />
          </label>
          <label>
            Application readiness
            <select
              value={profile.readiness}
              onChange={event => update("readiness", event.target.value)}
            >
              <option>Drafting</option>
              <option>Needs a review</option>
              <option>Ready to tailor</option>
            </select>
          </label>
          <div className="cv-actions">
            <Button
              type="button"
              className="ink-button"
              onClick={copyOutline}
              disabled={!hasContent}
            >
              Copy as text
            </Button>
            <button
              type="button"
              onClick={downloadOutline}
              disabled={!hasContent}
            >
              Download .md
            </button>
            <small>
              {hasContent
                ? "Plain text with headings — paste it into any CV template."
                : "Write something above and it can be copied or downloaded."}
            </small>
          </div>
        </form>
      </div>
    </section>
  );
}
