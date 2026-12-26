/** Re-mounted on every navigation inside a gym, so each page fades and rises in (off under reduced motion). */
export default function GymTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-page-in">{children}</div>;
}
