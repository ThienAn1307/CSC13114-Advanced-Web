# The load test for PA#5 criterion 4. Plain Node: no npm install, no files read at run time.
#   docker build -t leetkob-load load
#   docker run --rm -e BASE_URL -e LAB_ID -e LOAD_PASSWORD leetkob-load
# Same pinned base as deploy/Dockerfile (node:24.11.1-alpine).
FROM node:24.11.1-alpine@sha256:682368d8253e0c3364b803956085c456a612d738bd635926d73fa24db3ce53d7
WORKDIR /load
COPY run.mjs report.mjs ./
USER node
CMD ["node", "run.mjs"]
