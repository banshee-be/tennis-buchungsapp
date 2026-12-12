self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("TV Europabad Marbach", {
      body: event.data?.text() || "Neue Vereinsnachricht",
      icon: "/app-icon/192",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/verein"));
});
