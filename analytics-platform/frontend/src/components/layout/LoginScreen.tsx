import React, { useState } from 'react';
import { BarChart3, AlertCircle, Mail, Lock, Eye, EyeOff } from 'lucide-react';
import { analyticsService } from '../../services/analyticsService';
import type { AdminUserInfo } from '../../types/analytics.types';

interface LoginScreenProps {
  onLoginSuccess: (token: string, user: AdminUserInfo) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const response = await analyticsService.login(email, password);
      const resData = response.data;
      if (resData?.status === 200 && resData?.data?.accessToken) {
        const rawRole = resData.data.user?.role;
        const userRole = (typeof rawRole === 'string' ? rawRole : rawRole?.role_name || '').toLowerCase();
        if (userRole !== 'admin' && resData.data.user?.role_id !== 1) {
          setError('Quyền truy cập bị từ chối. Chỉ dành cho Quản trị viên (Admin).');
          return;
        }
        onLoginSuccess(resData.data.accessToken, {
          email: resData.data.user?.email || 'admin@meemart.com',
          role: 'Quản trị viên',
        });
      } else {
        setError(resData?.message || 'Thông tin đăng nhập không chính xác.');
      }
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          (err.response?.status === 401
            ? 'Tài khoản hoặc mật khẩu không chính xác.'
            : 'Lỗi kết nối cổng xác thực.')
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex items-center justify-center p-4">
      <div className="w-full max-w-[420px]">
        <div className="flex flex-col items-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-[#F97316] text-white flex items-center justify-center shadow-sm mb-3">
            <BarChart3 size={22} />
          </div>
          <h1 className="text-xl font-bold text-[#1E293B]">MeeMart Behavior Analytics</h1>
          <p className="text-xs text-slate-500 mt-1">
            Cổng phân tích hành vi khách hàng &amp; chiến lược bán hàng
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-7 shadow-sm space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">
                Email hoặc số điện thoại
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@meemart.com"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-10 py-2.5 text-sm focus:outline-none focus:bg-white focus:border-[#F97316]"
                  required
                />
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">Mật khẩu</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-10 py-2.5 text-sm focus:outline-none focus:bg-white focus:border-[#F97316]"
                  required
                />
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-sm rounded-xl cursor-pointer disabled:opacity-50 transition-colors"
            >
              {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
