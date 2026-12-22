import { useSearchParams } from "react-router-dom";
import { SectionTabs } from "../components/SectionTabs";
import SchedulePage from "./escala";
import MotorPage from "./motor";
import OnCallPage from "./plantao";
import AbsencesPage from "./ausencias";
import PlanningPage from "./planejamento";

const TABS = [
  { to: "/escala", label: "Escala" },
  { to: "/escala?aba=plantao", label: "Plantão" },
  { to: "/escala?aba=regras", label: "Regras e banco de horas" },
  { to: "/escala?aba=ausencias", label: "Ausências" },
  { to: "/escala?aba=planejamento", label: "Planejamento 6x1 → 5x2" },
];

export default function ScheduleHubPage() {
  const [params] = useSearchParams();
  const aba = params.get("aba");
  return (<><SectionTabs tabs={TABS} />{aba === "plantao" ? <MotorPage /> : aba === "regras" ? <OnCallPage /> : aba === "ausencias" ? <AbsencesPage /> : aba === "planejamento" ? <PlanningPage /> : <SchedulePage />}</>);
}
