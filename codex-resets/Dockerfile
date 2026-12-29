FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
RUN mkdir /state /config && chown node:node /state /config && chmod 700 /state /config
COPY VERSION VERSION
COPY scripts/core.js scripts/core.js
COPY scripts/telegram/*.js scripts/telegram/
USER node
ENTRYPOINT ["node","scripts/telegram/service.js"]
CMD ["serve"]
