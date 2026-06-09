# Деплой проекта на Railway

## 1. Что уже подготовлено
- `server.js` использует `process.env.PORT`, как требует Railway.
- Данные MS SQL вынесены в переменные окружения.
- Добавлены `.gitignore`, `.env.example`, `railway.json`.
- Не загружай на Railway: `node_modules`, `.env`, `ngrok.exe`.

## 2. Переменные окружения в Railway
В Railway открой проект → Variables и добавь:

```env
DB_USER=yakon_user
DB_PASS=твой_пароль
DB_SERVER=адрес_твоего_SQL_Server
DB_PORT=1433
DB_NAME=Yakon1
DB_ENCRYPT=false
```

Важно: `DB_SERVER` не должен быть `localhost`, потому что Railway не видит базу на твоём компьютере.
Нужен внешний MS SQL сервер с открытым доступом по порту 1433.

## 3. Деплой через GitHub
1. Создай репозиторий GitHub.
2. Загрузи файлы проекта, кроме `node_modules`, `.env`, `ngrok.exe`.
3. Railway → New Project → Deploy from GitHub Repo.
4. Выбери репозиторий.
5. Добавь переменные окружения из пункта 2.
6. Нажми Deploy.

## 4. Деплой через Railway CLI
```bash
npm install -g @railway/cli
railway login
railway init
railway up
```

## 5. Локальный запуск
Создай `.env` по примеру `.env.example`, затем:

```bash
npm install
npm start
```

Открой http://localhost:3000
