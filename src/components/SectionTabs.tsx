import { NavLink } from "react-router-dom";
import styles from "./SectionTabs.module.css";

export type SectionTab = { to: string; label: string };

export const SectionTabs = ({ tabs }: { tabs: SectionTab[] }) => (
  <nav className={styles.tabs} aria-label="Seções">
    {tabs.map((tab) => (
      <NavLink key={tab.to} to={tab.to} end className={({ isActive }) => `${styles.tab} ${isActive ? styles.active : ""}`}>
        {tab.label}
      </NavLink>
    ))}
  </nav>
);
