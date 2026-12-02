import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import shipperApi from "../api/shipperApi";

export const ProfilePage: React.FC = () => {
  const { user, updateUser } = useAuth();

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name || "");
      setPhone(user.phone || "");
      setAvatarPreview(user.avatar_url || null);
    }
  }, [user]);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setAvatarFile(file);
      const reader = new FileReader();
      reader.onloadend = () => setAvatarPreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!fullName.trim()) {
      setErrorMessage("Họ và tên không được để trống.");
      return;
    }

    try {
      setSaving(true);
      setSavedSuccess(false);
      let uploadedAvatarUrl = user?.avatar_url;

      if (avatarFile) {
        const uploadRes = await shipperApi.uploadImage(avatarFile);
        if (uploadRes.length === 0) throw new Error("Máy chủ không trả về ảnh đại diện.");
        uploadedAvatarUrl = uploadRes[0];
      }

      const updatedProfile = await shipperApi.updateProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        avatar_url: uploadedAvatarUrl,
      });

      updateUser(updatedProfile);
      setAvatarFile(null);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (error: any) {
      setErrorMessage(error.response?.data?.message || error.message || "Không thể cập nhật thông tin tài khoản.");
    } finally {
      setSaving(false);
    }
  };

  const displayName = fullName || user?.email || "Quản trị viên vận hành";
  const userInitials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "QT";

  return (
    <div className="portal-page profile-page">
      <div className="page-header-row">
        <div className="page-title-block">
          <span className="page-eyebrow">CÀI ĐẶT HỆ THỐNG</span>
          <h2 className="page-heading">Cài Đặt Tài Khoản</h2>
          <p className="page-subtitle">
            Quản lý thông tin định danh và cấu hình tài khoản Quản trị viên vận hành.
          </p>
        </div>
      </div>

      <div className="profile-layout-grid">
        <div className="portal-panel profile-form-panel">
          <div className="panel-head-inline">
            <div>
              <span className="panel-eyebrow">THÔNG TIN CÁ NHÂN</span>
              <p className="panel-desc">Trạng thái tài khoản: Đang hoạt động</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="profile-main-form">
            {savedSuccess && (
              <div className="notice notice--success">
                <span>Cập nhật cài đặt tài khoản thành công! Dữ liệu đã được lưu vào hệ thống.</span>
              </div>
            )}
            {errorMessage && (
              <div className="notice notice--error">
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="avatar-upload-row">
              <div
                className="profile-avatar-display text-mono"
                onClick={() => fileInputRef.current?.click()}
              >
                {avatarPreview ? (
                  <img src={avatarPreview} alt="Ảnh đại diện" className="avatar-img" />
                ) : (
                  <span>{userInitials}</span>
                )}
              </div>
              <div className="avatar-action-text">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={handleAvatarChange}
                />
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Thay đổi ảnh đại diện
                </button>
                <span className="avatar-hint">Hỗ trợ ảnh tĩnh kích thước tối đa 2 MB</span>
              </div>
            </div>

            <div className="form-fields-grid">
              <div className="form-group">
                <label className="form-label" htmlFor="fullName">Họ và tên</label>
                <input
                  id="fullName"
                  type="text"
                  className="input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nhập họ và tên"
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="phone">Số điện thoại liên hệ</label>
                <input
                  id="phone"
                  type="tel"
                  className="input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Nhập số điện thoại"
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="email">Email đăng nhập</label>
                <input
                  id="email"
                  type="email"
                  className="input"
                  value={user?.email || ""}
                  disabled
                  readOnly
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="roleLabel">Chức danh</label>
                <input
                  id="roleLabel"
                  type="text"
                  className="input"
                  value="Quản trị viên vận hành"
                  disabled
                  readOnly
                />
              </div>
            </div>

            <div className="form-submit-row">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </div>

        <div className="portal-panel profile-card-panel">
          <div className="partner-badge-head">
            <span className="partner-code">QUẢN TRỊ VẬN HÀNH</span>
            <span className="partner-tier">TOÀN QUYỀN</span>
          </div>

          <div className="partner-summary">
            <div className="partner-avatar-big text-mono">
              {avatarPreview ? (
                <img src={avatarPreview} alt="Ảnh đại diện" className="avatar-img" style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} />
              ) : (
                userInitials
              )}
            </div>
            <strong className="partner-fullname">{displayName}</strong>
            <span className="partner-email text-mono">{user?.email || "admin@ute-express.local"}</span>
          </div>

          <div className="partner-metrics-list">
            <div className="partner-metric-item">
              <span className="metric-label">CHỨC DANH</span>
              <strong className="metric-val">Quản trị viên vận hành</strong>
            </div>

            <div className="partner-metric-item">
              <span className="metric-label">PHẠM VI QUẢN LÝ</span>
              <strong className="metric-val text-primary">Toàn hệ thống</strong>
            </div>

            <div className="partner-metric-item">
              <span className="metric-label">ĐƠN VỊ TÍCH HỢP</span>
              <strong className="metric-val">Giao Hàng Nhanh (GHN)</strong>
            </div>

            <div className="partner-metric-item">
              <span className="metric-label">TRẠNG THÁI TÀI KHOẢN</span>
              <span className="status-pill status-pill--delivered">
                <span className="status-pill__dot" />
                <span>Đang hoạt động</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProfilePage;
