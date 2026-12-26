location = /science { return 302 /science/; }
location ^~ /science/api/ {
    client_max_body_size 4100000;
    client_body_buffer_size 196k;
    proxy_pass http://127.0.0.1:8317/api/;
    proxy_set_header Host 127.0.0.1;
    proxy_set_header Cookie "";
    proxy_set_header X-Forwarded-For "";
    proxy_read_timeout 960s;
    proxy_next_upstream off;
    proxy_cache off;
    access_log off;
    add_header Cache-Control no-store always;
    add_header X-Content-Type-Options nosniff always;
}
location ^~ /science/ {
    alias /opt/science-video-studio/current/web/;
    index index.html;
    autoindex off;
    access_log off;
    add_header Cache-Control no-cache always;
    add_header X-Frame-Options DENY always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'; connect-src 'self'" always;
}
