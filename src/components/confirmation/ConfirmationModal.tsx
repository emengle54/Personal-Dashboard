import { AlertTriangle, Check, X } from "lucide-react";
import type { ConfirmationRequest } from "../../types";

interface ConfirmationModalProps {
  request?: ConfirmationRequest;
  onResolve: (confirmed: boolean) => Promise<void>;
}

export function ConfirmationModal({ request, onResolve }: ConfirmationModalProps) {
  if (!request) return null;

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="confirmation-modal" role="dialog" aria-modal="true" aria-labelledby="confirmation-title">
        <div className="modal-title">
          <AlertTriangle size={22} />
          <div>
            <h2 id="confirmation-title">Confirmation Required</h2>
            <p>{request.prompt}</p>
          </div>
        </div>
        <div className="confirmation-grid">
          <span>Current filename</span>
          <strong>{request.currentFilename ?? "Unknown"}</strong>
          <span>Proposed filename</span>
          <strong>{request.proposedFilename ?? "Unknown"}</strong>
          <span>Current path</span>
          <strong>{request.currentPath ?? "Unknown"}</strong>
          <span>Proposed path</span>
          <strong>{request.proposedPath ?? "No move proposed"}</strong>
          <span>Current department</span>
          <strong>{request.currentDepartment ?? "Unclassified"}</strong>
          <span>Proposed department</span>
          <strong>{request.proposedDepartment ?? "Unchanged"}</strong>
          <span>Reason</span>
          <strong>{request.reason}</strong>
          <span>Confidence</span>
          <strong>{Math.round(request.confidence * 100)}%</strong>
        </div>
        <div className="modal-actions">
          <button className="action-button ghost" type="button" onClick={() => void onResolve(false)}>
            <X size={16} />
            Cancel
          </button>
          <button className="action-button" type="button" onClick={() => void onResolve(true)}>
            <Check size={16} />
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}
