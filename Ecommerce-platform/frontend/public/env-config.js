// File mặc định cho môi trường dev local.
// Trên Docker production, /docker-entrypoint.d/40-runtime-env.sh sẽ ghi đè file này từ biến môi trường của container (file env).
window.__ENV__ = window.__ENV__ || {};
