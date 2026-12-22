import { useSearchParams } from "react-router-dom";
import { SectionTabs } from "../components/SectionTabs";
import CashPage from "./caixa";
import TripsPage from "./viagens";

const TABS = [
  { to: "/caixa", label: "Caixa" },
  { to: "/caixa?aba=viagens", label: "Viagens e diárias" },
];

export default function CashHubPage() {
  const [params] = useSearchParams();
  return (<><SectionTabs tabs={TABS} />{params.get("aba") === "viagens" ? <TripsPage /> : <CashPage />}</>);
}
