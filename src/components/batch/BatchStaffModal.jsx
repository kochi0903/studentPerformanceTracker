import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { Loader2, Users, X } from 'lucide-react';
import Modal from '../common/Modal';
import { batchService } from '../../services/batchService';
import { userService } from '../../services/userService';

const BatchStaffModal = ({ isOpen, onClose, batch, onSaved }) => {
  const user = useSelector((state) => state.auth.user);
  const [users, setUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [primaryTrainerUid, setPrimaryTrainerUid] = useState(batch?.primaryTrainerUid || '');
  const [secondaryTrainerUids, setSecondaryTrainerUids] = useState(
    Array.isArray(batch?.secondaryTrainerUids) ? batch.secondaryTrainerUids : [],
  );
  const [coordinatorUid, setCoordinatorUid] = useState(batch?.coordinatorUid || '');

  useEffect(() => {
    if (!isOpen || !batch) return;
    let active = true;

    const loadUsers = async () => {
      try {
        const list = await userService.getAllUsers();
        if (active) setUsers(list);
      } catch (err) {
        if (active) setError(err.message || 'Failed to load users');
      } finally {
        if (active) setLoadingUsers(false);
      }
    };

    loadUsers();
    return () => {
      active = false;
    };
  }, [isOpen, batch]);

  const trainers = useMemo(
    () => users.filter((item) => (item.role || 'trainer') === 'trainer'),
    [users],
  );

  const coordinators = useMemo(
    () => users.filter((item) => item.role === 'coordinator'),
    [users],
  );

  const toggleSecondary = (uid) => {
    setSecondaryTrainerUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!batch?.id) return;

    setSaving(true);
    setError('');
    try {
      const mapping = await batchService.updateBatchStaff(
        batch.id,
        {
          primaryTrainerUid: primaryTrainerUid || null,
          secondaryTrainerUids: secondaryTrainerUids.filter((uid) => uid !== primaryTrainerUid),
          coordinatorUid: coordinatorUid || null,
        },
        user,
      );
      if (onSaved) onSaved(batch.id, mapping);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save staff mapping');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-lg" closeOnBackdrop={!saving}>
      <div className="px-6 py-5 flex items-center justify-between border-b border-gray-100">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-indigo-600 rounded-lg flex items-center justify-center">
            <Users className="text-white" size={18} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-gray-900">Map Batch Staff</h2>
            <p className="text-[11px] text-gray-400 mt-0.5">{batch?.name}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors text-gray-400 hover:text-gray-700 cursor-pointer disabled:opacity-40"
        >
          <X size={18} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        {loadingUsers ? (
          <div className="flex items-center justify-center py-8 text-gray-400">
            <Loader2 className="animate-spin mr-2" size={18} /> Loading users…
          </div>
        ) : (
          <>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-widest mb-1.5">
                Primary Trainer (1)
              </label>
              <select
                value={primaryTrainerUid}
                onChange={(e) => setPrimaryTrainerUid(e.target.value)}
                className="input-field"
              >
                <option value="">Unassigned</option>
                {trainers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name || t.email} ({t.email})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-widest mb-1.5">
                Secondary Trainers (1 or more)
              </label>
              <div className="max-h-36 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
                {trainers.filter((t) => t.id !== primaryTrainerUid).length === 0 ? (
                  <p className="p-3 text-xs text-gray-400">No additional trainers available.</p>
                ) : (
                  trainers
                    .filter((t) => t.id !== primaryTrainerUid)
                    .map((t) => (
                      <label
                        key={t.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={secondaryTrainerUids.includes(t.id)}
                          onChange={() => toggleSecondary(t.id)}
                          className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>{t.name || t.email}</span>
                        <span className="text-xs text-gray-400 ml-auto">{t.email}</span>
                      </label>
                    ))
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-widest mb-1.5">
                Coordinator (1)
              </label>
              <select
                value={coordinatorUid}
                onChange={(e) => setCoordinatorUid(e.target.value)}
                className="input-field"
              >
                <option value="">Unassigned</option>
                {coordinators.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || c.email} ({c.email})
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        {error && (
          <div className="bg-red-50 border border-red-100 text-red-600 px-4 py-3 rounded-lg text-sm">
            {error}
          </div>
        )}

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="btn-ghost flex-1 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || loadingUsers}
            className="btn-primary flex-[2] flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : 'Save Mapping'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default BatchStaffModal;
