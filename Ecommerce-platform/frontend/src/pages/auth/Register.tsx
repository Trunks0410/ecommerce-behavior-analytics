import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import ReCAPTCHA from "react-google-recaptcha";
import { useGoogleLogin } from "@react-oauth/google";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/shared/components/ui/Button";
import { Input } from "@/shared/components/ui/Input";
import { Card } from "@/shared/components/ui/Card";
import { publicAxios } from "@/shared/api/axiosClient";
import { googleLoginThunk } from "@/app/stores/slices/authSlice";
import type { AppDispatch } from "@/app/stores/store";
import { cartService } from "@/services/cartService";
import { getEnv } from "@/shared/config/env";

const Register = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    phone: "",
    password: "",
    confirm_password: "",
  });
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.id]: e.target.value,
    });
  };

  const handleRecaptchaChange = (token: string | null) => {
    setRecaptchaToken(token);
  };

  const handleGoogleRegister = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      setError("");
      setLoading(true);
      try {
        const result = await dispatch(
          googleLoginThunk(tokenResponse.access_token),
        );
        if (googleLoginThunk.fulfilled.match(result)) {
          const token = result.payload.accessToken;
          await cartService.syncGuestCart(token);
          queryClient.invalidateQueries({ queryKey: ["cart"] });
          navigate("/", { replace: true });
        } else {
          setError((result.payload as string) || "Đăng ký bằng Google thất bại!");
        }
      } catch (err: any) {
        setError("Không thể kết nối máy chủ khi đăng ký Google.");
      } finally {
        setLoading(false);
      }
    },
    onError: (err) => {
      console.error("Google Register Failed:", err);
      setError("Xác thực Google thất bại hoặc đã bị hủy. Vui lòng thử lại.");
    },
  });

  const onClickGoogleRegister = () => {
    const clientId = getEnv("VITE_GOOGLE_CLIENT_ID");
    if (!clientId || clientId === "YOUR_GOOGLE_CLIENT_ID") {
      console.error("[Auth] Missing VITE_GOOGLE_CLIENT_ID configuration.");
      setError("Đăng ký bằng Google hiện không khả dụng. Vui lòng thử lại sau.");
      return;
    }
    setError("");
    handleGoogleRegister();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (formData.password !== formData.confirm_password) {
      setError("Mật khẩu nhập lại không khớp!");
      return;
    }

    if (!recaptchaToken) {
      setError("Vui lòng xác thực reCAPTCHA!");
      return;
    }

    setLoading(true);
    try {
      const response = await publicAxios.post("/auth/register", {
        email: formData.email,
        phone: formData.phone,
        password: formData.password,
        fullName: formData.fullName,
        recaptchaToken: recaptchaToken,
      });

      if (response.status === 201 || response.status === 200) {
        alert("Đăng ký thành công! Vui lòng kiểm tra email để lấy mã OTP.");
        navigate(`/auth/verify-otp?email=${formData.email}`);
      } else {
        setError(response.data.message || "Đăng ký thất bại!");
      }
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          "Không thể kết nối đến server. Vui lòng thử lại sau!",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh md:h-dvh md:overflow-hidden flex items-center justify-center bg-[#faf9f6] px-4 py-3 sm:px-6">
      <main className="w-full max-w-5xl flex flex-col md:flex-row gap-5 lg:gap-7 items-stretch justify-center md:h-[min(680px,calc(100dvh-2rem))]">
        {/* Left Side - Image */}
        <div className="w-full md:w-[46%] relative hidden md:flex">
          <div className="card-brutal p-0 overflow-hidden bg-[#e6e2db] w-full h-full relative border-[3px]">
            <div className="absolute top-6 left-6 bg-white px-5 py-3 border-2 border-black shadow-brutal z-10">
              <h3 className="font-serif italic text-lg font-bold">
                Better Everyday Shopping
              </h3>
              <p className="text-xs font-bold tracking-widest uppercase mt-0.5">
                MEEMART MARKETPLACE
              </p>
            </div>
            <img
              src="https://images.unsplash.com/photo-1524758631624-e2822e304c36?q=80&w=1000&auto=format&fit=crop"
              alt="Marketplace lifestyle"
              className="w-full h-full object-cover mix-blend-multiply"
            />
            <div className="absolute bottom-6 left-6 right-6 bg-black text-white p-6 border-2 border-white">
              <p className="font-serif italic text-base lg:text-lg mb-3 leading-relaxed">
                "Mua sắm đúng nơi, đúng nhu cầu, đúng giá — mỗi lần đặt hàng đều dễ dàng hơn."
              </p>
              <p className="text-xs font-bold tracking-widest uppercase">
                — MEEMART MARKETPLACE
              </p>
            </div>
          </div>
        </div>

        {/* Right Side - Form */}
        <div className="w-full md:w-[54%] flex">
          <Card className="p-4 sm:p-5 rounded-xs sm:rounded-sm shadow-sm w-full h-full flex flex-col justify-center">
            <div className="mb-2.5">
              <h1 className="font-serif text-xl sm:text-2xl font-bold mb-0.5">
                Tạo tài khoản
              </h1>
              <p className="text-gray-600 text-xs">
                Tham gia cộng đồng MeeMart để nhận ưu đãi đặc quyền và hàng ngàn deal mới mỗi ngày.
              </p>
            </div>

            {error && (
              <div className="mb-2 p-2 bg-red-100 border-l-4 border-red-500 text-red-700 text-xs font-bold">
                {error}
              </div>
            )}

            <form className="space-y-2" onSubmit={handleSubmit}>
              <Input
                label="Họ và tên"
                id="fullName"
                type="text"
                placeholder="Nguyễn Văn A"
                className="[&>label]:mb-1"
                inputClassName="!py-1.5 text-sm"
                value={formData.fullName}
                onChange={handleChange}
                required
              />

              <Input
                label="Địa chỉ email"
                id="email"
                type="email"
                placeholder="Nhập địa chỉ email"
                className="[&>label]:mb-1"
                inputClassName="!py-1.5 text-sm"
                value={formData.email}
                onChange={handleChange}
                required
              />

              <Input
                label="Số điện thoại"
                id="phone"
                type="tel"
                placeholder="0123456789"
                className="[&>label]:mb-1"
                inputClassName="!py-1.5 text-sm"
                value={formData.phone}
                onChange={handleChange}
                required
              />

              <Input
                label="Mật khẩu"
                id="password"
                type="password"
                placeholder="Nhập mật khẩu"
                className="[&>label]:mb-1"
                inputClassName="!py-1.5 text-sm"
                value={formData.password}
                onChange={handleChange}
                required
              />

              <Input
                label="Xác nhận mật khẩu"
                id="confirm_password"
                type="password"
                placeholder="Nhập lại mật khẩu"
                className="[&>label]:mb-1"
                inputClassName="!py-1.5 text-sm"
                value={formData.confirm_password}
                onChange={handleChange}
                required
              />

              <div className="flex justify-center">
                <div className="scale-[0.82] origin-center -my-2">
                  {getEnv("VITE_RECAPTCHA_SITE_KEY") ? (
                    <ReCAPTCHA
                      sitekey={getEnv("VITE_RECAPTCHA_SITE_KEY")}
                      onChange={handleRecaptchaChange}
                    />
                  ) : (
                    <p className="text-xs text-amber-600">
                      Không thể tải xác thực bảo mật. Vui lòng thử lại sau.
                    </p>
                  )}
                </div>
              </div>

              <Button
                className="w-full py-2 uppercase tracking-wider rounded-lg active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all"
                type="submit"
                disabled={loading}
              >
                {loading ? "Đang xử lý..." : "Tạo tài khoản"}
              </Button>
            </form>

            <div className="mt-2.5">
              <div className="relative flex items-center justify-center">
                <div className="absolute border-t border-gray-300 w-full"></div>
                <span className="bg-white px-3 text-[11px] font-bold text-gray-500 uppercase tracking-widest relative">
                  HOẶC ĐĂNG KÝ NHANH BẰNG
                </span>
              </div>

              <button
                type="button"
                onClick={onClickGoogleRegister}
                disabled={loading}
                className="w-full mt-2 flex items-center justify-center space-x-2 border-2 border-black py-2 px-4 hover:bg-primary hover:text-white transition-all bg-white font-bold text-sm rounded-lg active:translate-x-[2px] active:translate-y-[2px] active:shadow-none cursor-pointer"
              >
                <img
                  src="https://www.svgrepo.com/show/475656/google-color.svg"
                  alt="Google"
                  className="w-4 h-4"
                />
                <span>Tiếp tục với Google</span>
              </button>
            </div>

            <div className="mt-2.5 text-center pt-2 border-t border-gray-200">
              <p className="text-xs sm:text-sm">
                Đã có tài khoản?{" "}
                <Link
                  to="/auth/login"
                  className="font-bold text-primary hover:underline"
                >
                  Đăng nhập ngay
                </Link>
              </p>
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
};

export default Register;
