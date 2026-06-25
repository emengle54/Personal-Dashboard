import { BrainCircuit, Building2, Network } from "lucide-react";
import type { Department } from "../../types";

interface DepartmentCardsProps {
  departments: Department[];
}

export function DepartmentCards({ departments }: DepartmentCardsProps) {
  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>Departments</h1>
          <p>Primary department assignment stays distinct, while AI can also act as a cross-functional tag.</p>
        </div>
      </div>
      <div className="department-grid">
        {departments.map((department) => (
          <div className="department-card" key={department.code}>
            <div className="department-icon">{department.code === "AI" ? <BrainCircuit size={22} /> : <Building2 size={22} />}</div>
            <h2>{department.name}</h2>
            <p>{department.description}</p>
            <div className="department-stats">
              <span>{department.fileCount ?? 0} files</span>
              <span>{department.aiTaggedCount ?? 0} AI-tagged</span>
            </div>
          </div>
        ))}
      </div>
      <div className="interconnect-strip">
        <Network size={18} />
        <span>USPV and GlobalPV are related but distinct. AI can stand alone or tag work inside any department.</span>
      </div>
    </div>
  );
}
