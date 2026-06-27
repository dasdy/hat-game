export default function Centered({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-5 p-14 text-center">
      {children}
    </section>
  )
}
