FROM nginx:alpine
COPY dist /usr/share/nginx/html
RUN printf 'server {\n  listen 80;\n  root /usr/share/nginx/html;\n  index index.html;\n  location = /index.html {\n    add_header Cache-Control "no-cache, no-store, must-revalidate";\n  }\n  location = /env-config.js {\n    add_header Cache-Control "no-cache, no-store, must-revalidate";\n  }\n  location / {\n    try_files $uri $uri/ /index.html;\n  }\n}\n' > /etc/nginx/conf.d/default.conf

RUN printf '#!/bin/sh\nset -e\ncat <<EOF > /usr/share/nginx/html/env-config.js\nwindow.__ENV__ = {\n  VITE_APP_MODE: "%s",\n  VITE_API_BASE_URL: "%s",\n  VITE_ECOMMERCE_URL: "%s",\n  VITE_ADMIN_URL: "%s",\n  VITE_SHIPPER_PORTAL_URL: "%s",\n  VITE_ANALYTICS_URL: "%s",\n  VITE_GOOGLE_CLIENT_ID: "%s",\n  VITE_RECAPTCHA_SITE_KEY: "%s"\n};\nEOF\n' \
  '${VITE_APP_MODE}' \
  '${VITE_API_BASE_URL}' \
  '${VITE_ECOMMERCE_URL}' \
  '${VITE_ADMIN_URL}' \
  '${VITE_SHIPPER_PORTAL_URL}' \
  '${VITE_ANALYTICS_URL}' \
  '${VITE_GOOGLE_CLIENT_ID}' \
  '${VITE_RECAPTCHA_SITE_KEY}' > /docker-entrypoint.d/40-runtime-env.sh \
  && chmod +x /docker-entrypoint.d/40-runtime-env.sh

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
