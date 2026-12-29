# Copyright (C) 2026 taysunov
# SPDX-License-Identifier: GPL-3.0-only
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
LABEL org.opencontainers.image.licenses="GPL-3.0-only"
WORKDIR /app
RUN mkdir /state /config && chown node:node /state /config && chmod 700 /state /config
COPY VERSION LICENSE ./
COPY scripts/core.js scripts/core.js
COPY scripts/telegram/*.js scripts/telegram/
# A private macOS installation can have owner-only permissions.
RUN chmod 0555 scripts scripts/telegram && chmod 0444 VERSION LICENSE scripts/core.js scripts/telegram/*.js
USER node
ENTRYPOINT ["node","scripts/telegram/service.js"]
CMD ["serve"]
