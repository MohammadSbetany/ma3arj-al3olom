import Link from "@/components/link";
import { m } from "@/lib/i18n";

export default function NotFound() {
  return (
    <div className="wrap max-w-xl py-20">
      <h1 className="text-2xl font-bold">{m.common.notFound}</h1>
      <p className="mt-2 text-soft">{m.common.notFoundNote}</p>
      <Link href="/" className="btn-main mt-6">{m.common.backHome}</Link>
    </div>
  );
}
