import { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { CheckCircle2, History, Loader2, RefreshCw, Save, ShieldCheck, Users } from "lucide-react";
import {
  setConfig,
  setConfigLoading,
  setConfigError,
} from "../../store/settingsSlice";
import { settingsService } from "../../services/settingsService";
import { userService } from "../../services/userService";
import { auditService } from "../../services/auditService";
import { VALID_ROLES, canViewAuditLogs, normalizeRole } from "../../utils/accessRules";
import { normalizeRatingRules } from "../../utils/ratingConfig";

const SettingsPage = () => {
  const dispatch = useDispatch();
  const { config, loading } = useSelector((state) => state.settings);
  const user = useSelector((state) => state.auth.user);
  const [draftRules, setDraftRules] = useState(null);
  const [saving, setSaving] = useState(false);

  const activeRules = useMemo(
    () => draftRules ?? normalizeRatingRules(config),
    [draftRules, config],
  );

  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [updatingUid, setUpdatingUid] = useState(null);

  const [auditLogs, setAuditLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logFilter, setLogFilter] = useState("");

  const role = normalizeRole(user);
  const isAdmin = canViewAuditLogs(user);

  useEffect(() => {
    const load = async () => {
      dispatch(setConfigLoading(true));
      try {
        const data = await settingsService.getAppSettings();
        dispatch(setConfig(data));
      } catch (error) {
        dispatch(setConfigError(error.message));
      }
    };

    load();
  }, [dispatch]);

  const refreshAdminData = async () => {
    if (!isAdmin) return;
    setUsersLoading(true);
    setLogsLoading(true);
    try {
      const [userList, logList] = await Promise.all([
        userService.getAllUsers(),
        auditService.getAuditLogs(100),
      ]);
      setUsers(userList);
      setAuditLogs(logList);
    } catch (error) {
      console.error("Unable to load admin data", error);
    } finally {
      setUsersLoading(false);
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;

    Promise.all([userService.getAllUsers(), auditService.getAuditLogs(100)])
      .then(([userList, logList]) => {
        if (!active) return;
        setUsers(userList);
        setAuditLogs(logList);
      })
      .catch((error) => {
        console.error("Unable to load admin data", error);
      });

    return () => {
      active = false;
    };
  }, [isAdmin]);

  const filteredLogs = useMemo(() => {
    const queryText = logFilter.trim().toLowerCase();
    if (!queryText) return auditLogs;
    return auditLogs.filter(
      (entry) =>
        (entry.action || "").toLowerCase().includes(queryText) ||
        (entry.actorName || "").toLowerCase().includes(queryText) ||
        (entry.targetType || "").toLowerCase().includes(queryText) ||
        (entry.targetId || "").toLowerCase().includes(queryText),
    );
  }, [auditLogs, logFilter]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const nextConfig = { ...config, ratingRules: activeRules };
      await settingsService.updateAppSettings(nextConfig);
      dispatch(setConfig(nextConfig));
    } catch (error) {
      dispatch(setConfigError(error.message));
    } finally {
      setSaving(false);
    }
  };

  const updateLabel = (index, value) => {
    setDraftRules((prev) =>
      (prev ?? activeRules).map((rule, ruleIndex) =>
        ruleIndex === index ? { ...rule, label: value } : rule,
      ),
    );
  };

  const toggleActive = (index) => {
    setDraftRules((prev) =>
      (prev ?? activeRules).map((rule, ruleIndex) =>
        ruleIndex === index ? { ...rule, isActive: !rule.isActive } : rule,
      ),
    );
  };

  const handleRoleChange = async (targetUid, nextRole) => {
    if (!isAdmin) return;
    setUpdatingUid(targetUid);
    try {
      await userService.updateUserRole(targetUid, nextRole, user);
      setUsers((prev) =>
        prev.map((u) => (u.id === targetUid ? { ...u, role: nextRole } : u)),
      );
      const refreshedLogs = await auditService.getAuditLogs(100);
      setAuditLogs(refreshedLogs);
    } catch (error) {
      console.error("Unable to update user role", error);
    } finally {
      setUpdatingUid(null);
    }
  };

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto w-full space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.3em] text-indigo-500">
            Admin Controls
          </p>
          <h1 className="text-2xl font-semibold text-gray-900 mt-2">
            Performance Settings
          </h1>
          <p className="text-sm text-gray-500 mt-2">
            Customize rating scales, manage user roles, and review system audit logs.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-indigo-100 bg-indigo-50 px-3 py-2 text-sm text-indigo-700 capitalize">
          <ShieldCheck size={15} />
          {role} access
        </div>
      </div>

      {/* Rating Scale */}
      <div className="card p-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Rating scale</h2>
            <p className="text-sm text-gray-500">
              Rename labels and enable or disable rating levels for the team.
            </p>
          </div>
          <button
            onClick={handleSave}
            disabled={saving || !isAdmin}
            className="btn-primary flex items-center gap-2 disabled:opacity-40"
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={15} />}{" "}
            Save Changes
          </button>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="animate-spin" size={15} /> Loading settings…
          </div>
        ) : (
          <div className="space-y-3">
            {activeRules.map((rule, index) => (
              <div
                key={rule.key || `${rule.label}-${index}`}
                className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3"
              >
                <button
                  onClick={() => toggleActive(index)}
                  disabled={!isAdmin}
                  className={`h-6 w-6 rounded-full border ${
                    rule.isActive
                      ? "border-emerald-500 bg-emerald-500"
                      : "border-gray-300 bg-white"
                  }`}
                >
                  {rule.isActive ? (
                    <CheckCircle2 size={14} className="mx-auto text-white" />
                  ) : null}
                </button>
                <div className="flex-1">
                  <p className="text-xs uppercase tracking-[0.25em] text-gray-400">
                    Level {rule.value}
                  </p>
                  <input
                    value={rule.label}
                    onChange={(event) => updateLabel(index, event.target.value)}
                    disabled={!isAdmin}
                    className="input-field mt-2"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {isAdmin && (
        <>
          {/* User & Role Management */}
          <div className="card p-6">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2.5">
                <Users size={18} className="text-indigo-500" />
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">
                    User & Role Management
                  </h2>
                  <p className="text-sm text-gray-500 mt-0.5">
                    Assign admin, manager, coordinator, or trainer roles. New signups default to trainer.
                  </p>
                </div>
              </div>
            </div>

            {usersLoading ? (
              <div className="flex items-center gap-2 text-sm text-gray-500">
                <Loader2 className="animate-spin" size={15} /> Loading users…
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left">
                  <thead>
                    <tr className="border-b border-gray-200 text-[10px] uppercase tracking-[0.22em] text-gray-400">
                      <th className="py-3 pr-4">User</th>
                      <th className="py-3 pr-4">Email</th>
                      <th className="py-3 pr-4">Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.length === 0 ? (
                      <tr>
                        <td className="py-4 text-sm text-gray-500" colSpan={3}>
                          No user profiles found.
                        </td>
                      </tr>
                    ) : (
                      users.map((entry) => (
                        <tr key={entry.id} className="border-b border-gray-100">
                          <td className="py-3 pr-4 font-medium text-gray-800">
                            {entry.name || "Unnamed"}
                          </td>
                          <td className="py-3 pr-4 text-sm text-gray-500">
                            {entry.email || entry.id}
                          </td>
                          <td className="py-3 pr-4">
                            <select
                              value={entry.role || "trainer"}
                              disabled={updatingUid === entry.id}
                              onChange={(e) => handleRoleChange(entry.id, e.target.value)}
                              className="input-field max-w-[160px] capitalize"
                            >
                              {VALID_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Audit Logs */}
          <div className="card p-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
              <div className="flex items-center gap-2.5">
                <History size={18} className="text-indigo-500" />
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">Audit Logs</h2>
                  <p className="text-sm text-gray-500 mt-0.5">
                    Immutable activity trail for role changes, batch mapping, attendance, and student drops.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={logFilter}
                  onChange={(e) => setLogFilter(e.target.value)}
                  placeholder="Filter by action or actor…"
                  className="input-field max-w-xs text-xs"
                />
                <button
                  type="button"
                  onClick={refreshAdminData}
                  className="btn-secondary flex items-center gap-1.5 text-xs"
                >
                  <RefreshCw size={14} /> Refresh
                </button>
              </div>
            </div>

            {logsLoading ? (
              <div className="flex items-center gap-2 text-sm text-gray-500">
                <Loader2 className="animate-spin" size={15} /> Loading audit logs…
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 text-[10px] uppercase tracking-[0.22em] text-gray-400">
                      <th className="py-3 pr-4">Time</th>
                      <th className="py-3 pr-4">Actor</th>
                      <th className="py-3 pr-4">Action</th>
                      <th className="py-3 pr-4">Target</th>
                      <th className="py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.length === 0 ? (
                      <tr>
                        <td className="py-4 text-sm text-gray-500" colSpan={5}>
                          No audit logs recorded yet.
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((log) => (
                        <tr key={log.id} className="border-b border-gray-100 align-top">
                          <td className="py-3 pr-4 text-xs text-gray-500 whitespace-nowrap">
                            {log.createdAt ? new Date(log.createdAt).toLocaleString() : "—"}
                          </td>
                          <td className="py-3 pr-4">
                            <span className="font-medium text-gray-800">{log.actorName}</span>
                            <span className="ml-1.5 text-[10px] uppercase tracking-wider text-gray-400">
                              {log.actorRole}
                            </span>
                          </td>
                          <td className="py-3 pr-4 font-mono text-xs text-indigo-600">
                            {log.action}
                          </td>
                          <td className="py-3 pr-4 text-xs text-gray-600">
                            {log.targetType}:{log.targetId}
                          </td>
                          <td className="py-3 text-xs text-gray-500 max-w-xs truncate">
                            {JSON.stringify(log.details || {})}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default SettingsPage;
