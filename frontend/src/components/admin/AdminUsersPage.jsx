import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useSelector } from 'react-redux';
import {
  ShieldCheck,
  UserPlus,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  ChevronDown,
  Power,
} from 'lucide-react';
import {
  USER_ROLES,
  ALL_BATCH_ROLES,
  ROLE_LABELS,
} from '../../utils/accessRules';
import {
  listUsers,
  createUser,
  updateUser,
  listBatches,
} from '../../services/adminService';

const ROLE_BADGE_STYLES = {
  admin: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  manager: 'bg-violet-100 text-violet-700 border-violet-200',
  batch_coordinator: 'bg-amber-100 text-amber-700 border-amber-200',
  trainer: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  ta: 'bg-sky-100 text-sky-700 border-sky-200',
};

const getBatchId = (batch) => String(batch?._id || batch?.id || '');
const getUserId = (user) => String(user?._id || user?.id || '');

const BatchAssignmentSelector = ({ batches, selectedIds, disabled, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);

  if (disabled) {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
        All Batches
      </span>
    );
  }

  const selectedSet = new Set((selectedIds || []).map(String));
  const selectedNames = batches
    .filter((b) => selectedSet.has(getBatchId(b)))
    .map((b) => b.name);

  const toggleBatch = (batchId) => {
    const next = new Set(selectedSet);
    if (next.has(batchId)) {
      next.delete(batchId);
    } else {
      next.add(batchId);
    }
    onChange([...next]);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full min-w-[180px] max-w-[260px] flex items-center justify-between gap-2 px-3 py-1.5 text-xs bg-white border border-gray-200 rounded-lg hover:border-indigo-300 text-gray-700 transition-colors cursor-pointer"
      >
        <span className="truncate">
          {selectedNames.length > 0
            ? `${selectedNames.length} batch${selectedNames.length > 1 ? 'es' : ''}: ${selectedNames.join(', ')}`
            : 'No batches assigned'}
        </span>
        <ChevronDown size={14} className="text-gray-400 flex-shrink-0" />
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-10"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute left-0 mt-1.5 w-64 max-h-56 overflow-y-auto bg-white border border-gray-200 rounded-lg shadow-lg z-20 p-2 space-y-1">
            {batches.length === 0 ? (
              <p className="text-xs text-gray-400 px-2 py-2">No active batches found.</p>
            ) : (
              batches.map((batch) => {
                const id = getBatchId(batch);
                const checked = selectedSet.has(id);
                return (
                  <label
                    key={id}
                    className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-gray-50 cursor-pointer text-xs text-gray-700"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBatch(id)}
                      className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="truncate">{batch.name}</span>
                  </label>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
};

const AdminUsersPage = () => {
  const currentUser = useSelector((state) => state.auth.user);

  const [users, setUsers] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingUserId, setSavingUserId] = useState(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [feedback, setFeedback] = useState(null);

  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    name: '',
    email: '',
    role: 'trainer',
    assignedBatchIds: [],
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [fetchedUsers, fetchedBatches] = await Promise.all([
        listUsers({
          role: roleFilter,
          isActive: statusFilter,
          search,
        }),
        listBatches(),
      ]);
      setUsers(fetchedUsers);
      setBatches(fetchedBatches);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.message || 'Failed to load users and batches.',
      });
    } finally {
      setLoading(false);
    }
  }, [roleFilter, statusFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const roleCounts = useMemo(() => {
    const counts = { total: users.length };
    for (const role of USER_ROLES) {
      counts[role] = users.filter((u) => u.role === role).length;
    }
    return counts;
  }, [users]);

  const isSelfUser = (target) => {
    if (!currentUser || !target) return false;
    if (currentUser.email && target.email && target.email.toLowerCase() === currentUser.email.toLowerCase()) {
      return true;
    }
    if (currentUser.uid && target.firebaseUid && target.firebaseUid === currentUser.uid) {
      return true;
    }
    return false;
  };

  const handleUpdateUser = async (targetUser, patch, successMsg) => {
    const userId = getUserId(targetUser);
    setSavingUserId(userId);
    setFeedback(null);
    try {
      const updated = await updateUser(userId, patch);
      setUsers((prev) =>
        prev.map((u) => (getUserId(u) === userId ? updated : u))
      );
      setFeedback({ type: 'success', message: successMsg });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.message || 'Unable to update user.',
      });
    } finally {
      setSavingUserId(null);
    }
  };

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    setInviting(true);
    setFeedback(null);

    try {
      const payload = {
        name: inviteForm.name.trim(),
        email: inviteForm.email.trim(),
        role: inviteForm.role,
        assignedBatchIds: ALL_BATCH_ROLES.includes(inviteForm.role)
          ? []
          : inviteForm.assignedBatchIds,
      };
      const created = await createUser(payload);
      setUsers((prev) => [created, ...prev]);
      setInviteForm({ name: '', email: '', role: 'trainer', assignedBatchIds: [] });
      setIsInviteOpen(false);
      setFeedback({
        type: 'success',
        message: `Provisioned ${created.email} as ${ROLE_LABELS[created.role] || created.role}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.message || 'Failed to invite user.',
      });
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h1
                className="text-xl font-bold text-gray-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                User & Batch Access
              </h1>
              <p className="text-xs text-gray-500">
                Manage 5-role RBAC permissions, batch assignments, and account status.
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsInviteOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"
        >
          <UserPlus size={16} />
          Invite User
        </button>
      </div>

      {/* Role Summary Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-gray-200 rounded-xl p-3.5">
          <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">
            Total Users
          </p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{roleCounts.total}</p>
        </div>
        {USER_ROLES.map((role) => (
          <div key={role} className="bg-white border border-gray-200 rounded-xl p-3.5">
            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider truncate">
              {ROLE_LABELS[role]}
            </p>
            <p className="text-2xl font-bold text-gray-900 mt-1">{roleCounts[role] || 0}</p>
          </div>
        ))}
      </div>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'error' ? (
              <AlertCircle size={16} className="flex-shrink-0" />
            ) : (
              <CheckCircle2 size={16} className="flex-shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 hover:bg-black/5 rounded-md cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or email..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">All Roles</option>
          {USER_ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">All Status</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>

      {/* Users Table */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16 text-gray-500 gap-2.5">
            <Loader2 size={20} className="animate-spin text-indigo-600" />
            <span className="text-sm">Loading users...</span>
          </div>
        ) : users.length === 0 ? (
          <div className="text-center py-14 px-4">
            <p className="text-sm font-medium text-gray-600">No users match the current filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/70 text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Assigned Batches</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {users.map((targetUser) => {
                  const userId = getUserId(targetUser);
                  const isSelf = isSelfUser(targetUser);
                  const isBusy = savingUserId === userId;
                  const allBatchesRole = ALL_BATCH_ROLES.includes(targetUser.role);

                  return (
                    <tr key={userId} className="hover:bg-gray-50/60 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-xs font-bold flex-shrink-0">
                            {(targetUser.name || targetUser.email || 'U')[0].toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-gray-900 truncate">
                                {targetUser.name || 'Unnamed User'}
                              </span>
                              {isSelf && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 rounded">
                                  (You)
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-500 truncate">{targetUser.email}</p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <select
                          aria-label={`Role for ${targetUser.email}`}
                          value={targetUser.role}
                          disabled={isSelf || isBusy}
                          onChange={(e) =>
                            handleUpdateUser(
                              targetUser,
                              { role: e.target.value },
                              `Updated ${targetUser.email} role to ${ROLE_LABELS[e.target.value]}.`
                            )
                          }
                          className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed ${
                            ROLE_BADGE_STYLES[targetUser.role] || 'bg-gray-100 text-gray-700 border-gray-200'
                          }`}
                        >
                          {USER_ROLES.map((role) => (
                            <option key={role} value={role}>
                              {ROLE_LABELS[role]}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-3.5 px-4">
                        <BatchAssignmentSelector
                          batches={batches}
                          selectedIds={targetUser.assignedBatchIds || []}
                          disabled={allBatchesRole || isBusy}
                          onChange={(nextBatchIds) =>
                            handleUpdateUser(
                              targetUser,
                              { assignedBatchIds: nextBatchIds },
                              `Updated batch assignments for ${targetUser.email}.`
                            )
                          }
                        />
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            targetUser.isActive !== false
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-gray-100 text-gray-500 border border-gray-200'
                          }`}
                        >
                          {targetUser.isActive !== false ? 'Active' : 'Inactive'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={isSelf || isBusy}
                          onClick={() =>
                            handleUpdateUser(
                              targetUser,
                              { isActive: targetUser.isActive === false },
                              `${targetUser.email} is now ${
                                targetUser.isActive === false ? 'active' : 'inactive'
                              }.`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Power size={13} />
                          )}
                          {targetUser.isActive !== false ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Invite User Modal */}
      {isInviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <h2 className="text-base font-bold text-gray-900">Invite / Pre-provision User</h2>
              <button
                type="button"
                onClick={() => setIsInviteOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={inviteForm.name}
                  onChange={(e) =>
                    setInviteForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="Jane Doe"
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Google Sign-In Email
                </label>
                <input
                  type="email"
                  required
                  value={inviteForm.email}
                  onChange={(e) =>
                    setInviteForm((prev) => ({ ...prev, email: e.target.value }))
                  }
                  placeholder="jane@example.com"
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Role
                </label>
                <select
                  value={inviteForm.role}
                  onChange={(e) =>
                    setInviteForm((prev) => ({ ...prev, role: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {USER_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              </div>

              {!ALL_BATCH_ROLES.includes(inviteForm.role) && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    Assign Batches
                  </label>
                  <div className="max-h-36 overflow-y-auto border border-gray-200 rounded-lg p-2 space-y-1">
                    {batches.length === 0 ? (
                      <p className="text-xs text-gray-400 px-1">No active batches available.</p>
                    ) : (
                      batches.map((batch) => {
                        const id = getBatchId(batch);
                        const checked = inviteForm.assignedBatchIds.includes(id);
                        return (
                          <label
                            key={id}
                            className="flex items-center gap-2 px-2 py-1 rounded hover:bg-gray-50 text-xs text-gray-700 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setInviteForm((prev) => ({
                                  ...prev,
                                  assignedBatchIds: checked
                                    ? prev.assignedBatchIds.filter((bId) => bId !== id)
                                    : [...prev.assignedBatchIds, id],
                                }))
                              }
                              className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>{batch.name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setIsInviteOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviting}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {inviting && <Loader2 size={14} className="animate-spin" />}
                  Provision User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminUsersPage;
