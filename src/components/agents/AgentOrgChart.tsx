import { Bot, CheckCircle2, CircleDashed, Crown, PauseCircle } from "lucide-react";
import type { AgentOrgNode } from "../../types";

interface AgentOrgChartProps {
  orgChart: AgentOrgNode;
}

export function AgentOrgChart({ orgChart }: AgentOrgChartProps) {
  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>Agent Organization</h1>
          <p>Master Agent routes tasks to active and planned sub-agents through the registry.</p>
        </div>
      </div>
      <div className="org-chart">
        <AgentNode node={orgChart} master />
        <div className="org-children">
          {orgChart.children?.map((child) => (
            <AgentNode node={child} key={child.id} />
          ))}
        </div>
      </div>
    </div>
  );
}

function AgentNode({ node, master = false }: { node: AgentOrgNode; master?: boolean }) {
  return (
    <div className={master ? "agent-node master-node" : "agent-node"}>
      <div className="agent-node-title">
        {master ? <Crown size={20} /> : <Bot size={19} />}
        <div>
          <strong>{node.name}</strong>
          <span>{node.description}</span>
        </div>
        <StatusIcon status={node.status} />
      </div>
      <div className="capability-list">
        {node.capabilities.slice(0, master ? 8 : 5).map((capability) => (
          <span key={capability}>{capability}</span>
        ))}
      </div>
    </div>
  );
}

function StatusIcon({ status }: { status: string }) {
  if (status === "active") return <CheckCircle2 className="status-icon active" size={18} />;
  if (status === "paused") return <PauseCircle className="status-icon paused" size={18} />;
  return <CircleDashed className="status-icon planned" size={18} />;
}
