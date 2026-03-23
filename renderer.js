const { ipcRenderer } = require('electron');

const fileInput = document.getElementById('fileInput');
const convertBtn = document.getElementById('convertBtn');
const statusDiv = document.getElementById('status');

convertBtn.addEventListener('click', async () => {
    const file = fileInput.files[0];
    if (!file) {
        statusDiv.textContent = 'Выберите PDF файл!';
        return;
    }

    statusDiv.textContent = 'Конвертация...';
    convertBtn.disabled = true;

    try {
        const result = await ipcRenderer.invoke('convert-pdf', file.path);
        if (result.success) {
            statusDiv.textContent = `Готово! Файл сохранён: ${result.outputPath}`;
        } else {
            statusDiv.textContent = `Ошибка: ${result.error}`;
        }
    } catch (err) {
        statusDiv.textContent = `Ошибка: ${err.message}`;
    } finally {
        convertBtn.disabled = false;
    }
});