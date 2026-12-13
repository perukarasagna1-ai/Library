import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import api from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import {
  User, Mail, Lock, Save, Award, Flame, Trophy,
  CheckCircle2, AlertCircle, Calendar, Eye
} from 'lucide-react';

const ProfilePage = () => {
  const { user, updateProfile } = useAuth();

  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState('');
  const [pwdErr, setPwdErr] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  const [attempts, setAttempts] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setEmail(user.email || '');
      setBio(user.bio || '');
    }
  }, [user]);

  useEffect(() => {
    const fetchHistory = async () => {
      try {
        const res = await api.get('/attempts/my');
        setAttempts(res.data.attempts || []);
      } catch (error) {
        console.error('Failed to load quiz history:', error);
      } finally {
        setLoadingHistory(false);
      }
    };
    fetchHistory();
  }, []);

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileErr('');
    setSaving(true);
    try {
      await updateProfile({ name, email, bio });
      setProfileMsg('Profile updated successfully!');
    } catch (err) {
      setProfileErr(err.response?.data?.message || err.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPwdMsg('');
    setPwdErr('');
    if (newPassword.length < 6) {
      setPwdErr('New password must be at least 6 characters.');
      return;
    }
    setChangingPwd(true);
    try {
      const res = await api.put('/auth/change-password', { currentPassword, newPassword });
      setPwdMsg(res.data.message);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      setPwdErr(err.response?.data?.message || 'Failed to change password');
    } finally {
      setChangingPwd(false);
    }
  };

  return (
    <div className="pt-24 pb-20 min-h-screen">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header Card */}
        <div className="glass-card p-6 sm:p-8 mb-8 flex flex-col sm:flex-row items-center gap-6">
          <div className="w-20 h-20 rounded-2xl gradient-primary flex items-center justify-center text-white text-3xl font-extrabold shadow-lg shadow-violet-500/25 shrink-0">
            {user?.name?.charAt(0).toUpperCase()}
          </div>
          <div className="text-center sm:text-left flex-1">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white">
              {user?.name}
            </h1>
            <p className="text-gray-500 dark:text-gray-400 text-sm mb-3">{user?.email}</p>
            <div className="flex flex-wrap justify-center sm:justify-start gap-3">
              <span className="badge bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300 gap-1">
                <Trophy className="w-3.5 h-3.5" /> {user?.quizzesCompleted || 0} Quizzes
              </span>
              <span className="badge bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 gap-1">
                <Flame className="w-3.5 h-3.5" /> {user?.streak || 0} Day Streak
              </span>
              <span className="badge bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 gap-1">
                <Award className="w-3.5 h-3.5" /> {user?.achievements?.length || 0} Badges
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
          {/* Edit Profile */}
          <div className="glass-card p-6 sm:p-8">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-6 flex items-center gap-2">
              <User className="w-5 h-5 text-violet-500" /> Edit Profile
            </h2>

            {profileMsg && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> {profileMsg}
              </div>
            )}
            {profileErr && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 text-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" /> {profileErr}
              </div>
            )}

            <form onSubmit={handleProfileSave} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input-field"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={email}
                    readOnly
                    className="input-field !pl-10 opacity-75 cursor-not-allowed"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Bio
                </label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  rows={3}
                  placeholder="Tell us about your learning goals..."
                  className="input-field"
                />
              </div>
              <button type="submit" disabled={saving} className="btn-primary flex items-center gap-2">
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          </div>

          {/* Change Password */}
          <div className="glass-card p-6 sm:p-8">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-6 flex items-center gap-2">
              <Lock className="w-5 h-5 text-violet-500" /> Change Password
            </h2>

            {pwdMsg && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> {pwdMsg}
              </div>
            )}
            {pwdErr && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 text-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" /> {pwdErr}
              </div>
            )}

            <form onSubmit={handlePasswordChange} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="input-field"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  New Password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="input-field"
                  required
                />
              </div>
              <button type="submit" disabled={changingPwd} className="btn-secondary">
                {changingPwd ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>
        </div>

        {/* Quiz History */}
        <div className="glass-card p-6 sm:p-8">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-6 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-violet-500" /> Quiz History
          </h2>

          {loadingHistory ? (
            <LoadingSpinner text="Loading history..." />
          ) : attempts.length === 0 ? (
            <p className="text-gray-500 dark:text-gray-400 text-center py-8">
              You haven't completed any quizzes yet.{' '}
              <Link to="/categories" className="text-violet-600 dark:text-violet-400 font-semibold hover:underline">
                Start your first quiz!
              </Link>
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-white/10 text-xs uppercase text-gray-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">Quiz</th>
                    <th className="pb-3 font-semibold">Category</th>
                    <th className="pb-3 font-semibold">Score</th>
                    <th className="pb-3 font-semibold">Date</th>
                    <th className="pb-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200/50 dark:divide-white/5 text-sm">
                  {attempts.map((a) => (
                    <tr key={a._id} className="hover:bg-gray-50/50 dark:hover:bg-white/[0.02]">
                      <td className="py-3.5 font-semibold text-gray-900 dark:text-white">
                        {a.quiz?.title || 'Quiz'}
                      </td>
                      <td className="py-3.5 text-gray-500 dark:text-gray-400">
                        {a.quiz?.category?.name || '-'}
                      </td>
                      <td className="py-3.5">
                        <span className={`font-bold ${a.percentage >= 80 ? 'text-emerald-500' : a.percentage >= 50 ? 'text-blue-500' : 'text-red-500'}`}>
                          {a.score}/{a.totalQuestions} ({a.percentage}%)
                        </span>
                      </td>
                      <td className="py-3.5 text-gray-500 dark:text-gray-400">
                        {new Date(a.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 text-right">
                        <Link
                          to={`/review/${a._id}`}
                          className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-400 font-medium hover:underline"
                        >
                          <Eye className="w-4 h-4" /> Review
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProfilePage;
