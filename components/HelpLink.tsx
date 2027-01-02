"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useStore } from "@/lib/store";
import { useLang } from "@/components/LanguageProvider";
import { pick } from "@/components/TrainingText";
import { modulesFor, moduleAt } from "@/lib/training";

/** Har screen par: "yeh screen kaise chalayein" seedha usi ke guide par. */
export default function HelpLink() {
  const path = usePathname() || "/", { role } = useStore(), { lang } = useLang();
  const m = moduleAt(path);
  if (!m || !modulesFor(role).some((x) => x.id === m.id)) return null;
  return <Link className="help-link no-print" href={`/help?m=${m.id}`} data-no-translate>{pick(["How to use this screen", "यह स्क्रीन कैसे चलाएँ", "ਇਹ ਸਕ੍ਰੀਨ ਕਿਵੇਂ ਚਲਾਈਏ"], lang)}</Link>;
}
