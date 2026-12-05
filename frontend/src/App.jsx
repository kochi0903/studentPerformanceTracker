import React, { useEffect, useState } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useParams,
} from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../../server/firebase/firebase-config";
import { setUser } from "./store/authSlice";
import Login from "./components/auth/Login";
import Signup from "./components/auth/Signup";
import Dashboard from "./components/dashboard/Dashboard";
import AppLayout from "./components/layout/AppLayout";
import BatchList from "./components/batch/BatchList";
import StudentList from "./components/student/StudentList";
import LiveSession from "./components/live/LiveSession";
import SettingsPage from "./components/settings/SettingsPage";
import AttendancePage from "./components/batch/AttendancePage";
import AssessmentsPage from "./components/assessment/AssessmentsPage";
import AssociateSummaryPage from "./components/student/AssociateSummaryPage";
import AdminUsersPage from "./components/admin/AdminUsersPage";
import { apiRequest } from "./services/apiClient";
import {
  canManageUsers,
  canRunLiveSession,
  canViewBatch,
} from "./utils/accessRules";
import { Loader2 } from "lucide-react";

const FullPageLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-[#F5F3FF]">
    <Loader2 className="animate-spin text-indigo-500" size={32} />
  </div>
);

const ProtectedRoute = ({ children, theaterMode = false, allowedCheck = null }) => {
  const { user, loading } = useSelector((state) => state.auth);
  const { batchId } = useParams();
  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (allowedCheck && !allowedCheck(user, batchId)) {
    return <Navigate to="/" replace />;
  }
  return <AppLayout theaterMode={theaterMode}>{children}</AppLayout>;
};

function App() {
  const dispatch = useDispatch();
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        let backendUser = null;

        try {
          const token = await user.getIdToken();
          const meData = await apiRequest("/api/auth/me", { token });
          backendUser = meData?.user || meData || null;
        } catch (err) {
          console.error("Unable to load profile", err);
        }

        const resolvedRole = backendUser?.role || "trainer";
        const resolvedBatchIds = backendUser?.assignedBatchIds || [];

        dispatch(
          setUser({
            id: backendUser?._id || backendUser?.id || null,
            uid: user.uid,
            email: backendUser?.email || user.email,
            name: backendUser?.name || user.displayName,
            photoURL: user.photoURL,
            role: resolvedRole,
            assignedBatchIds: resolvedBatchIds,
            isActive: backendUser?.isActive ?? true,
            profile: backendUser || null,
          }),
        );
      } else {
        dispatch(setUser(null));
      }
      setInitializing(false);
    });
    return () => unsubscribe();
  }, [dispatch]);

  if (initializing) return <FullPageLoader />;

  return (
    <Router>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/batches"
          element={
            <ProtectedRoute>
              <BatchList />
            </ProtectedRoute>
          }
        />
        <Route
          path="/students"
          element={
            <ProtectedRoute>
              <StudentList />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <SettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/assessments"
          element={
            <ProtectedRoute>
              <AssessmentsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute allowedCheck={canManageUsers}>
              <AdminUsersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/attendance/:batchId"
          element={
            <ProtectedRoute allowedCheck={canViewBatch}>
              <AttendancePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/live/:batchId"
          element={
            <ProtectedRoute theaterMode={true} allowedCheck={canRunLiveSession}>
              <LiveSession />
            </ProtectedRoute>
          }
        />
        <Route
          path="/summary/:batchId/:associateId"
          element={
            <ProtectedRoute allowedCheck={canViewBatch}>
              <AssociateSummaryPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

export default App;
