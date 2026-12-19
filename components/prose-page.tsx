export function ProsePage({ title, body, children }: { title: string; body: string[]; children?: React.ReactNode }) {
  return (
    <div className="wrap max-w-3xl py-8">
      <h1 className="text-2xl font-bold">{title}</h1>
      <div className="mt-4 grid gap-4 text-[1.05rem]">{body.map((p) => <p key={p}>{p}</p>)}</div>
      {children}
    </div>
  );
}
