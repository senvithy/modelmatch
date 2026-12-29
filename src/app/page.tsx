import { Home } from "@/components/Home";
import { isMockMode } from "@/lib/engine/mock";

export const dynamic = "force-dynamic"; // mock mode is decided per deployment

export default function Page() {
  return <Home mock={isMockMode()} />;
}
