# Compiler image: the finished image is addressed by its immutable image ID at runtime.
FROM alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
RUN apk add --no-cache g++ coreutils tar
COPY supervisor.cpp /tmp/supervisor.cpp
RUN g++ -std=c++17 -O2 /tmp/supervisor.cpp -o /usr/local/bin/judge-supervisor \
    && rm /tmp/supervisor.cpp
