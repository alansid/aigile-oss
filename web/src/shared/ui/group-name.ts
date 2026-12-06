// 群組名稱：伺服器送出網頁時把標題裡的預設名換成管理員設定的名字
export const groupName = document.title || 'Aigile-Switch';
document.documentElement.classList.add('gn-ready'); // 樣式在名字確定前先藏起來
