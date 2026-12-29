import Nav from "@/components/Nav";
import ThisWeek from "@/components/ThisWeek";
import { getHome } from "@/lib/home";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const home = await getHome();
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <ThisWeek home={home} />
      </main>
    </>
  );
}
