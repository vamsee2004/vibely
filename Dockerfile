# Build the React app, then serve it from Flask in one container.

FROM node:20-slim AS build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt gunicorn
COPY backend/ ./backend/
COPY --from=build /app/frontend/dist ./frontend/dist
ENV PORT=8000
EXPOSE 8000
WORKDIR /app/backend
CMD gunicorn --bind 0.0.0.0:$PORT --workers 2 "app:create_app()"
