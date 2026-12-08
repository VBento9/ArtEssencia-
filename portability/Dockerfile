# Experimental isolated HTTP service only. Not a production installer.
FROM node:22-bookworm-slim
WORKDIR /opt/artessencia
COPY --chown=node:node portability/config.cjs portability/server.cjs ./portability/
USER node
ENV AE_ENV=isolated AE_PORT=8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD ["node","-e","fetch('http://127.0.0.1:8787/healthz').then(r=>r.json()).then(j=>{if(!j.ok||j.ready!==false||j.externalServices!=='disabled')process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node","portability/server.cjs"]
