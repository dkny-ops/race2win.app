import { LocalizedHome } from "@/components/marketing/localized-home";

export default function PublicHome() {
  return <LocalizedHome username={null} authenticated={false} owner={false} playHref="https://play.racetowin.app/games/race-to-win" publicHome />;
}
