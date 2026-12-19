import { ProsePage } from "@/components/prose-page";
import { m } from "@/lib/i18n";

export const metadata = { title: m.pages.about.title };

export default function Page() {
  return <ProsePage title={m.pages.about.title} body={m.pages.about.body} />;
}
