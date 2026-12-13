import React, { useState, useEffect } from 'react';
import api from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import {
  Shield, Users, BookOpen, HelpCircle, BarChart3, Plus,
  Trash2, Edit3, X, CheckCircle2, AlertCircle, FolderPlus
} from 'lucide-react';

const AdminDashboard = () => {
  const [activeTab, setActiveTab] = useState('overview');
  const [stats, setStats] = useState(null);
  const [categories, setCategories] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Category Form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // New Quiz Form
  const [quizTitle, setQuizTitle] = useState('');
  const [quizDesc, setQuizDesc] = useState('');
  const [quizCat, setQuizCat] = useState('');
  const [quizDiff, setQuizDiff] = useState('medium');
  const [quizDuration, setQuizDuration] = useState(10);
  const [newQuestions, setNewQuestions] = useState([
    { questionText: '', options: ['', '', '', ''], correctAnswer: 0, explanation: '' },
  ]);

  // Edit Questions Modal
  const [editingQuiz, setEditingQuiz] = useState(null);
  const [quizQuestions, setQuizQuestions] = useState([]);
  const [editingQuestion, setEditingQuestion] = useState(null);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [statsRes, catsRes, quizzesRes, usersRes] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/categories'),
        api.get('/quizzes?limit=100'),
        api.get('/admin/users'),
      ]);
      setStats(statsRes.data.stats);
      setCategories(catsRes.data.categories || []);
      setQuizzes(quizzesRes.data.quizzes || []);
      setUsers(usersRes.data.users || []);
      if (catsRes.data.categories?.length > 0 && !quizCat) {
        setQuizCat(catsRes.data.categories[0]._id);
      }
    } catch (err) {
      setError('Failed to load admin data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const notify = (msg) => {
    setMessage(msg);
    setError('');
    setTimeout(() => setMessage(''), 3500);
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    try {
      const slug = catName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      await api.post('/categories', { name: catName, slug, description: catDesc });
      setCatName('');
      setCatDesc('');
      notify('Category created successfully!');
      fetchAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create category');
    }
  };

  const handleAddQuestionRow = () => {
    setNewQuestions((prev) => [
      ...prev,
      { questionText: '', options: ['', '', '', ''], correctAnswer: 0, explanation: '' },
    ]);
  };

  const handleQuestionChange = (idx, field, value) => {
    setNewQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, [field]: value } : q))
    );
  };

  const handleOptionChange = (qIdx, oIdx, value) => {
    setNewQuestions((prev) =>
      prev.map((q, i) =>
        i === qIdx
          ? { ...q, options: q.options.map((o, j) => (j === oIdx ? value : o)) }
          : q
      )
    );
  };

  const handleCreateQuiz = async (e) => {
    e.preventDefault();
    try {
      await api.post('/quizzes', {
        title: quizTitle,
        description: quizDesc,
        category: quizCat,
        difficulty: quizDiff,
        duration: Number(quizDuration),
        questions: newQuestions,
      });
      setQuizTitle('');
      setQuizDesc('');
      setNewQuestions([
        { questionText: '', options: ['', '', '', ''], correctAnswer: 0, explanation: '' },
      ]);
      notify('Quiz created successfully!');
      fetchAll();
      setActiveTab('quizzes');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create quiz');
    }
  };

  const handleDeleteQuiz = async (id) => {
    if (!window.confirm('Are you sure you want to delete this quiz?')) return;
    try {
      await api.delete(`/quizzes/${id}`);
      notify('Quiz deleted successfully');
      fetchAll();
    } catch (err) {
      setError('Failed to delete quiz');
    }
  };

  const openQuestionsModal = async (quiz) => {
    setEditingQuiz(quiz);
    try {
      const res = await api.get(`/admin/quizzes/${quiz._id}/questions`);
      setQuizQuestions(res.data.questions || []);
    } catch (err) {
      setError('Failed to load questions');
    }
  };

  const handleSaveEditedQuestion = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/admin/questions/${editingQuestion._id}`, editingQuestion);
      setEditingQuestion(null);
      const res = await api.get(`/admin/quizzes/${editingQuiz._id}/questions`);
      setQuizQuestions(res.data.questions || []);
      notify('Question updated!');
    } catch (err) {
      setError('Failed to update question');
    }
  };

  const handleDeleteQuestion = async (qId) => {
    try {
      await api.delete(`/admin/questions/${qId}`);
      setQuizQuestions((prev) => prev.filter((q) => q._id !== qId));
      notify('Question deleted');
      fetchAll();
    } catch (err) {
      setError('Failed to delete question');
    }
  };

  const handleDeleteUser = async (uId) => {
    if (!window.confirm('Delete this user account?')) return;
    try {
      await api.delete(`/admin/users/${uId}`);
      notify('User deleted');
      fetchAll();
    } catch (err) {
      setError('Failed to delete user');
    }
  };

  if (loading) {
    return (
      <div className="pt-28 min-h-screen flex items-center justify-center">
        <LoadingSpinner size="lg" text="Loading Admin Panel..." />
      </div>
    );
  }

  return (
    <div className="pt-24 pb-20 min-h-screen">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-extrabold text-gray-900 dark:text-white flex items-center gap-2.5">
              <Shield className="w-8 h-8 text-violet-500" /> Admin Control Panel
            </h1>
            <p className="text-gray-600 dark:text-gray-400">
              Manage categories, quizzes, questions, users, and platform statistics
            </p>
          </div>
        </div>

        {message && (
          <div className="mb-6 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" /> {message}
          </div>
        )}
        {error && (
          <div className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-400 flex items-center gap-2">
            <AlertCircle className="w-5 h-5" /> {error}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 mb-8">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'quizzes', label: 'Manage Quizzes' },
            { id: 'create-quiz', label: 'Create Quiz' },
            { id: 'categories', label: 'Categories' },
            { id: 'users', label: 'Registered Users' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                activeTab === tab.id
                  ? 'gradient-primary text-white shadow-lg shadow-violet-500/25'
                  : 'glass-card text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <div className="space-y-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { label: 'Total Users', value: stats?.totalUsers || 0, icon: Users, color: 'text-blue-500' },
                { label: 'Active Quizzes', value: stats?.totalQuizzes || 0, icon: BookOpen, color: 'text-violet-500' },
                { label: 'Total Questions', value: stats?.totalQuestions || 0, icon: HelpCircle, color: 'text-emerald-500' },
                { label: 'Quiz Attempts', value: stats?.totalAttempts || 0, icon: BarChart3, color: 'text-amber-500' },
              ].map((item, i) => (
                <div key={i} className="glass-card p-6">
                  <item.icon className={`w-8 h-8 ${item.color} mb-3`} />
                  <div className="text-3xl font-extrabold text-gray-900 dark:text-white">{item.value}</div>
                  <div className="text-sm text-gray-500 dark:text-gray-400">{item.label}</div>
                </div>
              ))}
            </div>

            <div className="glass-card p-6">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-4">
                Recent Participation
              </h2>
              {stats?.recentAttempts?.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-white/10 text-gray-500">
                        <th className="pb-3">User</th>
                        <th className="pb-3">Quiz</th>
                        <th className="pb-3">Score</th>
                        <th className="pb-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200/50 dark:divide-white/5">
                      {stats.recentAttempts.map((a) => (
                        <tr key={a._id}>
                          <td className="py-3 font-medium">{a.user?.name || 'User'}</td>
                          <td className="py-3">{a.quiz?.title || 'Quiz'}</td>
                          <td className="py-3 font-bold text-violet-500">{a.percentage}%</td>
                          <td className="py-3 text-gray-500">{new Date(a.createdAt).toLocaleDateString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-gray-500 text-sm">No quiz attempts recorded yet.</p>
              )}
            </div>
          </div>
        )}

        {/* Manage Quizzes Tab */}
        {activeTab === 'quizzes' && (
          <div className="glass-card p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">All Quizzes ({quizzes.length})</h2>
              <button onClick={() => setActiveTab('create-quiz')} className="btn-primary text-sm flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> New Quiz
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-white/10 text-gray-500">
                    <th className="pb-3">Title</th>
                    <th className="pb-3">Category</th>
                    <th className="pb-3">Difficulty</th>
                    <th className="pb-3">Questions</th>
                    <th className="pb-3">Duration</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200/50 dark:divide-white/5">
                  {quizzes.map((q) => (
                    <tr key={q._id}>
                      <td className="py-3.5 font-semibold text-gray-900 dark:text-white">{q.title}</td>
                      <td className="py-3.5 text-gray-500">{q.category?.name}</td>
                      <td className="py-3.5">
                        <span className={`badge-${q.difficulty}`}>{q.difficulty}</span>
                      </td>
                      <td className="py-3.5">{q.questionCount}</td>
                      <td className="py-3.5">{q.duration} min</td>
                      <td className="py-3.5 text-right space-x-2">
                        <button
                          onClick={() => openQuestionsModal(q)}
                          className="p-2 rounded-lg bg-blue-500/10 text-blue-500 hover:bg-blue-500/20"
                          title="Edit Questions"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteQuiz(q._id)}
                          className="p-2 rounded-lg bg-red-500/10 text-red-500 hover:bg-red-500/20"
                          title="Delete Quiz"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Create Quiz Tab */}
        {activeTab === 'create-quiz' && (
          <div className="glass-card p-6 sm:p-8">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-6">Create New Quiz</h2>
            <form onSubmit={handleCreateQuiz} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1.5">Quiz Title</label>
                  <input
                    type="text"
                    value={quizTitle}
                    onChange={(e) => setQuizTitle(e.target.value)}
                    className="input-field"
                    placeholder="e.g., React Hooks Mastery"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1.5">Category</label>
                  <select
                    value={quizCat}
                    onChange={(e) => setQuizCat(e.target.value)}
                    className="input-field"
                    required
                  >
                    {categories.map((c) => (
                      <option key={c._id} value={c._id} className="bg-navy-900 text-white">
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1.5">Difficulty</label>
                  <select
                    value={quizDiff}
                    onChange={(e) => setQuizDiff(e.target.value)}
                    className="input-field"
                  >
                    <option value="easy" className="bg-navy-900 text-white">Easy</option>
                    <option value="medium" className="bg-navy-900 text-white">Medium</option>
                    <option value="hard" className="bg-navy-900 text-white">Hard</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1.5">Duration (minutes)</label>
                  <input
                    type="number"
                    min="1"
                    max="120"
                    value={quizDuration}
                    onChange={(e) => setQuizDuration(e.target.value)}
                    className="input-field"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1.5">Description</label>
                <textarea
                  value={quizDesc}
                  onChange={(e) => setQuizDesc(e.target.value)}
                  className="input-field"
                  rows={2}
                  required
                />
              </div>

              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold">Questions ({newQuestions.length})</h3>
                  <button type="button" onClick={handleAddQuestionRow} className="btn-secondary text-sm flex items-center gap-1.5">
                    <Plus className="w-4 h-4" /> Add Question
                  </button>
                </div>

                {newQuestions.map((q, qIdx) => (
                  <div key={qIdx} className="p-5 rounded-2xl bg-gray-50 dark:bg-white/5 border border-gray-200 dark:border-white/10 space-y-4">
                    <p className="font-bold text-sm text-violet-500">Question {qIdx + 1}</p>
                    <input
                      type="text"
                      value={q.questionText}
                      onChange={(e) => handleQuestionChange(qIdx, 'questionText', e.target.value)}
                      placeholder="Enter question text..."
                      className="input-field"
                      required
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`correct-${qIdx}`}
                            checked={q.correctAnswer === oIdx}
                            onChange={() => handleQuestionChange(qIdx, 'correctAnswer', oIdx)}
                            className="w-4 h-4 accent-violet-600"
                            title="Mark as correct answer"
                          />
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => handleOptionChange(qIdx, oIdx, e.target.value)}
                            placeholder={`Option ${oIdx + 1}`}
                            className="input-field !py-2"
                            required
                          />
                        </div>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={q.explanation}
                      onChange={(e) => handleQuestionChange(qIdx, 'explanation', e.target.value)}
                      placeholder="Optional explanation..."
                      className="input-field !py-2 text-sm"
                    />
                  </div>
                ))}
              </div>

              <button type="submit" className="btn-primary">
                Create Quiz
              </button>
            </form>
          </div>
        )}

        {/* Categories Tab */}
        {activeTab === 'categories' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="glass-card p-6">
              <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                <FolderPlus className="w-5 h-5 text-violet-500" /> Add Category
              </h2>
              <form onSubmit={handleCreateCategory} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1.5">Category Name</label>
                  <input
                    type="text"
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1.5">Description</label>
                  <textarea
                    value={catDesc}
                    onChange={(e) => setCatDesc(e.target.value)}
                    className="input-field"
                    rows={3}
                    required
                  />
                </div>
                <button type="submit" className="btn-primary w-full">Create Category</button>
              </form>
            </div>

            <div className="lg:col-span-2 glass-card p-6">
              <h2 className="text-lg font-bold mb-4">Existing Categories ({categories.length})</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {categories.map((c) => (
                  <div key={c._id} className="p-4 rounded-xl bg-gray-50 dark:bg-white/5 border border-gray-200/50 dark:border-white/10">
                    <h3 className="font-bold text-gray-900 dark:text-white">{c.name}</h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{c.description}</p>
                    <span className="text-xs font-semibold text-violet-500 mt-2 inline-block">{c.quizCount} quizzes</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Users Tab */}
        {activeTab === 'users' && (
          <div className="glass-card p-6">
            <h2 className="text-xl font-bold mb-4">Registered Users ({users.length})</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-white/10 text-gray-500">
                    <th className="pb-3">Name</th>
                    <th className="pb-3">Email</th>
                    <th className="pb-3">Role</th>
                    <th className="pb-3">Quizzes</th>
                    <th className="pb-3">Streak</th>
                    <th className="pb-3">Last Login</th>
                    <th className="pb-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200/50 dark:divide-white/5">
                  {users.map((u) => (
                    <tr key={u._id}>
                      <td className="py-3 font-semibold">{u.name}</td>
                      <td className="py-3 text-gray-500">{u.email}</td>
                      <td className="py-3">
                        <span className={`badge ${u.role === 'admin' ? 'bg-violet-500/20 text-violet-400' : 'bg-gray-500/20 text-gray-400'}`}>
                          {u.role}
                        </span>
                      </td>
                      <td className="py-3">{u.quizzesCompleted}</td>
                      <td className="py-3">{u.streak} days</td>
                      <td className="py-3 text-gray-500">
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : '—'}
                      </td>
                      <td className="py-3 text-right">
                        {u.role !== 'admin' && (
                          <button
                            onClick={() => handleDeleteUser(u._id)}
                            className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Edit Questions Modal */}
      {editingQuiz && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="glass-card max-w-2xl w-full p-6 max-h-[85vh] overflow-y-auto animate-scale-in">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-xl font-bold">Questions: {editingQuiz.title}</h3>
              <button onClick={() => { setEditingQuiz(null); setEditingQuestion(null); }}>
                <X className="w-5 h-5" />
              </button>
            </div>

            {editingQuestion ? (
              <form onSubmit={handleSaveEditedQuestion} className="space-y-4">
                <input
                  type="text"
                  value={editingQuestion.questionText}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, questionText: e.target.value })}
                  className="input-field"
                  required
                />
                {editingQuestion.options.map((opt, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={editingQuestion.correctAnswer === i}
                      onChange={() => setEditingQuestion({ ...editingQuestion, correctAnswer: i })}
                    />
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const opts = [...editingQuestion.options];
                        opts[i] = e.target.value;
                        setEditingQuestion({ ...editingQuestion, options: opts });
                      }}
                      className="input-field !py-2"
                      required
                    />
                  </div>
                ))}
                <div className="flex gap-3">
                  <button type="button" onClick={() => setEditingQuestion(null)} className="btn-secondary">Cancel</button>
                  <button type="submit" className="btn-primary">Save Question</button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                {quizQuestions.map((q, idx) => (
                  <div key={q._id} className="p-4 rounded-xl bg-gray-50 dark:bg-white/5 flex items-start justify-between gap-4">
                    <div>
                      <p className="font-semibold text-sm">Q{idx + 1}. {q.questionText}</p>
                      <p className="text-xs text-emerald-500 mt-1">Correct: {q.options[q.correctAnswer]}</p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button onClick={() => setEditingQuestion(q)} className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-500/10">
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button onClick={() => handleDeleteQuestion(q._id)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
