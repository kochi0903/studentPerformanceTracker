import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { studentService } from "../../services/studentService";
import AssociateSummaryView from "./AssociateSummaryView";

const AssociateSummaryPage = () => {
  const { batchId, associateId } = useParams();
  const navigate = useNavigate();

  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadSummary = useCallback(async () => {
    if (!batchId || !associateId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await studentService.getAssociateSummary(
        batchId,
        associateId
      );
      setSummary(data);
    } catch (err) {
      setError(err.message || "Failed to load associate summary");
    } finally {
      setLoading(false);
    }
  }, [batchId, associateId]);

  useEffect(() => {
    if (!batchId || !associateId) return undefined;
    let active = true;

    studentService
      .getAssociateSummary(batchId, associateId)
      .then((data) => {
        if (!active) return;
        setSummary(data);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Failed to load associate summary");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [batchId, associateId]);

  const associate = summary?.associate || {};

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6 print:max-w-none print:px-0 print:py-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-200">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="p-2 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors cursor-pointer print:hidden"
            title="Go Back"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
              Individual Associate Summary
            </p>
            <h1 className="text-xl font-bold text-gray-900">
              {associate.name || "Associate Report"}
            </h1>
            {(associate.email || associate.associateCode) && (
              <p className="text-xs text-gray-500 mt-0.5">
                {[associate.associateCode, associate.email]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
        </div>

        <div className="text-right hidden print:block">
          <p className="text-[11px] text-gray-500">
            Generated {new Date().toLocaleDateString()}
          </p>
        </div>
      </div>

      <AssociateSummaryView
        summary={summary}
        loading={loading}
        error={error}
        compact={false}
        onRetry={loadSummary}
        onPrint={() => window.print()}
      />
    </div>
  );
};

export default AssociateSummaryPage;
