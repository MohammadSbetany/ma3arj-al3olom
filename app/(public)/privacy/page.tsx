import { ProsePage } from "@/components/prose-page";
import { m } from "@/lib/i18n";

export const metadata = { title: m.pages.privacy.title };

export default function Page() {
  return <ProsePage title={m.pages.privacy.title} body={m.pages.privacy.body} />;
}
