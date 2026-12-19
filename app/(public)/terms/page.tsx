import { ProsePage } from "@/components/prose-page";
import { m } from "@/lib/i18n";

export const metadata = { title: m.pages.terms.title };

export default function Page() {
  return <ProsePage title={m.pages.terms.title} body={m.pages.terms.body} />;
}
