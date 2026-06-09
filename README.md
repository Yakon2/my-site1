# Моё Портфолио — полная версия

## Что внутри
- `index.html` — полный фронт с меню, чатом, друзьями, статусами, достижениями, уведомлениями и лайками.
- `server.js` — полный Express + MSSQL сервер.
- `create_tables.sql` — SQL-скрипт для создания всех таблиц.
- `package.json` — зависимости и команда запуска.

## Как поставить
1. Скопируй файлы в папку проекта.
2. В SQL Server Management Studio открой `create_tables.sql` и выполни его в базе `Yakon1`.
3. В терминале в папке проекта выполни:
   ```bash
   npm install
   npm start
   ```
4. Открой:
   http://localhost:3000

## Важно
Подключение к базе сейчас такое же, как у тебя было:
- user: yakon_user
- password: Password123!
- database: Yakon1
- server: localhost
