(function ($) {
    "use strict";

    var PAGE_SIZE = 40;
    var listXhr = null;
    var panelXhr = null;
    var activeNotificationId = null;
    var lastDateGroup = null;
    var searchTimer = null;

    var state = {
        skip: 0,
        hasMore: true,
        loading: false,
        tab: "unread",
        search: "",
        unreadTotal: 0,
        unreadUnique: 0
    };

    function getListEl() {
        return $("#notifications-inbox-list");
    }

    function getLoadMoreEl() {
        return $("#notifications-inbox-load-more");
    }

    function getDetailBody() {
        return $("#notification-detail-body");
    }

    function renderUnreadCounts() {
        var $counts = $("#notifications-unread-counts");
        if (!$counts.length) {
            return;
        }

        var total = Math.max(0, parseInt(state.unreadTotal, 10) || 0);
        var unique = Math.max(0, parseInt(state.unreadUnique, 10) || 0);

        $counts.find('[data-bs-toggle="tooltip"]').tooltip("dispose");

        if (!total && !unique) {
            $counts.attr("hidden", true).empty();
            return;
        }

        $counts.removeAttr("hidden").html(
            '<span class="notifications-inbox-tab-count" data-bs-toggle="tooltip" data-bs-placement="bottom" title="Всего непрочитанных">' + total + "</span>" +
            '<span class="notifications-inbox-tab-sep">·</span>' +
            '<span class="notifications-inbox-tab-count is-unique" data-bs-toggle="tooltip" data-bs-placement="bottom" title="Уникальных задач">' + unique + "</span>"
        );

        $counts.find('[data-bs-toggle="tooltip"]').tooltip();
    }

    function setUnreadCounts(total, unique) {
        if (typeof total === "number") {
            state.unreadTotal = Math.max(0, total);
        }
        if (typeof unique === "number") {
            state.unreadUnique = Math.max(0, unique);
        }
        renderUnreadCounts();
    }

    function adjustUnreadCounts(deltaTotal, deltaUnique) {
        setUnreadCounts(
            (parseInt(state.unreadTotal, 10) || 0) + (parseInt(deltaTotal, 10) || 0),
            (parseInt(state.unreadUnique, 10) || 0) + (parseInt(deltaUnique, 10) || 0)
        );
    }

    function avatarHue(initial) {
        if (!initial) {
            return "0";
        }

        var code = initial.toUpperCase().charCodeAt(0) || 65;
        return String((code % 5) + 1);
    }

    function getDateGroupLabel(dateStr) {
        if (!dateStr) {
            return "";
        }

        var parts = dateStr.split(/[\sT]/);
        var datePart = parts[0];
        var today = new Date();
        var todayStr = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");

        var yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        var yesterdayStr = yesterday.getFullYear() + "-" + String(yesterday.getMonth() + 1).padStart(2, "0") + "-" + String(yesterday.getDate()).padStart(2, "0");

        if (datePart === todayStr) {
            return "Сегодня";
        }

        if (datePart === yesterdayStr) {
            return "Вчера";
        }

        var d = new Date(datePart.replace(/-/g, "/"));
        if (isNaN(d.getTime())) {
            return datePart;
        }

        var months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
        return d.getDate() + " " + months[d.getMonth()];
    }

    function buildAvatar(item) {
        if (item.avatar_url) {
            return '<div class="notifications-inbox-avatar"><img src="' + item.avatar_url + '" alt=""></div>';
        }

        var initial = item.avatar_initial || "?";
        return '<div class="notifications-inbox-avatar" data-hue="' + avatarHue(initial) + '">' + $("<div>").text(initial).html() + "</div>";
    }

    function escapeHtml(text) {
        return $("<div>").text(text || "").html();
    }

    function linkifyPreview(text) {
        var escaped = escapeHtml(text);
        if (!escaped) {
            return "";
        }

        return escaped.replace(/(https?:\/\/[^\s<]+)/g, function (url) {
            var clean = url.replace(/[.,;:!?)]+$/g, "");
            var trailing = url.slice(clean.length);
            return '<a href="' + clean + '" class="notifications-inbox-preview-link" target="_blank" rel="noopener noreferrer">' + clean + "</a>" + trailing;
        });
    }

    function buildItemHtml(item) {
        var unreadClass = item.is_unread ? " is-unread" : "";
        var count = parseInt(item.group_count, 10) || 1;
        var badge = item.is_unread
            ? '<span class="notifications-inbox-badge">' + count + "</span>"
            : "";
        var title = escapeHtml(item.actor_name || "");
        var eventLabel = escapeHtml(item.event_label || "");
        var entity = escapeHtml(item.entity_title || "");
        var preview = linkifyPreview(item.preview || "");
        var project = escapeHtml(item.project_title || "");

        var entityHtml = entity ? '<div class="notifications-inbox-entity">' + entity + "</div>" : "";
        var projectHtml = project && project !== entity ? '<div class="notifications-inbox-entity">' + project + "</div>" : "";
        var previewHtml = preview ? '<div class="notifications-inbox-item-preview">' + preview + "</div>" : "";
        var statusHtml = "";
        if (item.task_status_label) {
            var statusColor = String(item.task_status_color || "#98a2b3").replace(/[^#a-fA-F0-9]/g, "");
            if (!/^#[0-9a-fA-F]{3,8}$/.test(statusColor)) {
                statusColor = "#98a2b3";
            }
            statusHtml = '<span class="notifications-inbox-task-status" style="--status-color:' + statusColor + '" title="' + escapeHtml(item.task_status_label) + '">' + escapeHtml(item.task_status_label) + "</span>";
        }

        return (
            '<div role="button" tabindex="0" class="notifications-inbox-item js-notification-inbox-item' + unreadClass + '" data-id="' + item.id + '" data-ids="' + (item.ids || [item.id]).join(",") + '" data-ticket-id="' + (item.ticket_id || "") + '" data-task-id="' + (item.task_id || "") + '" data-date-group="' + getDateGroupLabel(item.created_at_local || item.created_at) + '">' +
                buildAvatar(item) +
                '<div class="notifications-inbox-item-body">' +
                    '<div class="notifications-inbox-item-top">' +
                        '<div class="notifications-inbox-item-title">' + title + "</div>" +
                        '<span class="notifications-inbox-item-meta">' + statusHtml + badge + '<span class="notifications-inbox-time">' + (item.time_label || "") + "</span></span>" +
                    "</div>" +
                    '<div class="notifications-inbox-event">' + eventLabel + "</div>" +
                    entityHtml +
                    projectHtml +
                    previewHtml +
                "</div>" +
            "</div>"
        );
    }

    function tryMergeGroupedItem(item) {
        if (!item || !item.is_unread) {
            return false;
        }

        var ticketId = parseInt(item.ticket_id, 10) || 0;
        var taskId = parseInt(item.task_id, 10) || 0;
        if (!ticketId && !taskId) {
            return false;
        }

        var $existing = $(".js-notification-inbox-item").filter(function () {
            var $el = $(this);
            if (ticketId) {
                return (parseInt($el.attr("data-ticket-id"), 10) || 0) === ticketId;
            }
            return (parseInt($el.attr("data-task-id"), 10) || 0) === taskId;
        }).first();

        if (!$existing.length) {
            return false;
        }

        var existingIds = String($existing.attr("data-ids") || $existing.attr("data-id") || "")
            .split(",")
            .map(function (v) { return parseInt(v, 10); })
            .filter(Boolean);
        var incomingIds = (item.ids && item.ids.length ? item.ids : [item.id])
            .map(function (v) { return parseInt(v, 10); })
            .filter(Boolean);
        var merged = existingIds.slice();
        incomingIds.forEach(function (id) {
            if (merged.indexOf(id) === -1) {
                merged.push(id);
            }
        });

        $existing.attr("data-ids", merged.join(","));
        var $badge = $existing.find(".notifications-inbox-badge");
        if ($badge.length) {
            $badge.text(merged.length);
        } else {
            $existing.find(".notifications-inbox-item-meta").prepend('<span class="notifications-inbox-badge">' + merged.length + "</span>");
        }

        return true;
    }

    function appendItems(items, reset) {
        var $list = getListEl();

        if (reset) {
            $list.empty();
            lastDateGroup = null;
        }

        if (!items || !items.length) {
            if (reset) {
                $list.html('<div class="notifications-inbox-empty">Нет уведомлений</div>');
            }
            return;
        }

        var html = "";
        items.forEach(function (item) {
            if (!reset && tryMergeGroupedItem(item)) {
                return;
            }
            var group = getDateGroupLabel(item.created_at_local || item.created_at);
            if (group && group !== lastDateGroup) {
                html += '<div class="notifications-inbox-date-group">' + group + "</div>";
                lastDateGroup = group;
            }
            html += buildItemHtml(item);
        });

        if (html) {
            $list.append(html);
        }
    }

    function setLoading(isLoading) {
        state.loading = isLoading;
        var $more = getLoadMoreEl();

        if (isLoading && state.skip === 0) {
            getListEl().html('<div class="notifications-inbox-loading"><span class="spinning-btn spinning"></span> Загрузка...</div>');
            $more.empty();
            return;
        }

        if (isLoading) {
            $more.html('<div class="notifications-inbox-loading"><span class="spinning-btn spinning"></span></div>');
        }
    }

    function updateLoadMore(hasMore) {
        state.hasMore = !!hasMore;
        var $more = getLoadMoreEl();

        if (!hasMore) {
            $more.empty();
            return;
        }

        $more.html('<button type="button" class="btn btn-default btn-sm js-notifications-load-more">Ещё</button>');
    }

    function getFilterPayload() {
        var payload = {
            skip: state.skip,
            limit: PAGE_SIZE,
            tab: state.tab,
            search_by: state.search || ""
        };

        var filters = window.notificationInboxFilters || {};
        Object.keys(filters).forEach(function (key) {
            if (filters[key] !== null && filters[key] !== undefined && filters[key] !== "") {
                payload[key] = filters[key];
            }
        });

        // Visible tab wins: a deep link must not leave state.tab out of sync with the list.
        var visibleTab = $(".notifications-inbox-status-tabs button.is-active").attr("data-tab");
        if (visibleTab) {
            payload.tab = visibleTab;
            state.tab = visibleTab;
        }

        return payload;
    }

    function loadInbox(reset) {
        if (state.loading) {
            return;
        }

        if (reset) {
            state.skip = 0;
            state.hasMore = true;
        }

        if (!state.hasMore && !reset) {
            return;
        }

        setLoading(true);
        syncCsrf();

        if (listXhr && listXhr.readyState !== 4) {
            listXhr.abort();
        }

        listXhr = $.ajax({
            url: window.notificationInboxListUrl || (AppHelper.baseUrl + "index.php/notifications/inbox_list_data"),
            type: "POST",
            dataType: "json",
            data: getFilterPayload(),
            success: function (response) {
                setLoading(false);

                if (!response || !response.success) {
                    if (reset) {
                        getListEl().html('<div class="notifications-inbox-empty">Не удалось загрузить список</div>');
                    }
                    return;
                }

                appendItems(response.data, reset);
                if (typeof response.next_skip !== "undefined" && response.next_skip !== null) {
                    state.skip = parseInt(response.next_skip, 10) || 0;
                } else {
                    state.skip += (response.data || []).length;
                }
                var hasMore = !!(response.hasMore && (response.data || []).length);
                updateLoadMore(hasMore);
                setActiveItem(activeNotificationId);

                if (reset || typeof response.unread_total !== "undefined") {
                    setUnreadCounts(
                        parseInt(response.unread_total, 10) || 0,
                        parseInt(response.unread_unique, 10) || 0
                    );
                }
            },
            error: function (_, status) {
                setLoading(false);
                if (status === "abort") {
                    return;
                }

                if (reset) {
                    getListEl().html('<div class="notifications-inbox-empty">Не удалось загрузить список</div>');
                }
            }
        });
    }

    function updateNotificationUrl(notificationId) {
        if (!window.history || !window.history.replaceState) {
            return;
        }

        var url = new URL(window.location.href);

        if (notificationId) {
            url.searchParams.set("notification", notificationId);
        } else {
            url.searchParams.delete("notification");
        }

        window.history.replaceState({}, "", url.toString());
    }

    function setActiveItem(notificationId) {
        $(".js-notification-inbox-item").removeClass("is-active");

        if (!notificationId) {
            return;
        }

        $(".js-notification-inbox-item[data-id='" + notificationId + "']").addClass("is-active");
    }

    function setPanelState(hasOpen) {
        var $page = $("#notifications-page-content");

        if (hasOpen) {
            $page.addClass("has-notification-open");
        } else {
            $page.removeClass("has-notification-open");
        }
    }

    function showPanelLoading() {
        getDetailBody().html('<div class="notification-side-panel-loading"><span class="spinning-btn spinning"></span> Загрузка...</div>');
    }

    function findInboxItem(notificationId) {
        var $item = $(".js-notification-inbox-item[data-id='" + notificationId + "']");
        if ($item.length) {
            return $item;
        }

        return $(".js-notification-inbox-item").filter(function () {
            var ids = String($(this).attr("data-ids") || "").split(",");
            return ids.indexOf(String(notificationId)) !== -1;
        }).first();
    }

    function markItemRead(notificationId) {
        var $item = findInboxItem(notificationId);
        if (!$item.length) {
            return;
        }

        var wasUnread = $item.hasClass("is-unread");
        var badgeCount = parseInt($item.find(".notifications-inbox-badge").first().text(), 10) || 1;

        $item.removeClass("is-unread");
        $item.find(".notifications-inbox-badge").remove();

        if (wasUnread) {
            adjustUnreadCounts(-badgeCount, -1);
        }
    }

    function markItemUnread(notificationId) {
        var $item = findInboxItem(notificationId);
        if (!$item.length) {
            return;
        }

        var wasUnread = $item.hasClass("is-unread");
        $item.addClass("is-unread");
        if (!$item.find(".notifications-inbox-badge").length) {
            $item.find(".notifications-inbox-item-meta").prepend('<span class="notifications-inbox-badge">1</span>');
        }

        if (!wasUnread) {
            adjustUnreadCounts(1, 1);
        }
    }

    // Remembers the item the user explicitly marked as unread, so that refreshing
    // the page with its id in the URL does not mark it as read again.
    var KEEP_UNREAD_KEY = "notificationsInboxKeepUnread";

    function setKeepUnread(notificationId) {
        try {
            if (notificationId) {
                sessionStorage.setItem(KEEP_UNREAD_KEY, String(notificationId));
            } else {
                sessionStorage.removeItem(KEEP_UNREAD_KEY);
            }
        } catch (e) {
        }
    }

    function isKeptUnread(notificationId) {
        try {
            return sessionStorage.getItem(KEEP_UNREAD_KEY) === String(notificationId);
        } catch (e) {
            return false;
        }
    }

    function setNotificationUnread(notificationId) {
        notificationId = parseInt(notificationId, 10);
        if (!notificationId) {
            return;
        }

        var $item = findInboxItem(notificationId);

        var ids = [];
        if ($item.length) {
            ids = String($item.attr("data-ids") || $item.attr("data-id") || "")
                .split(",")
                .map(function (id) { return parseInt(id, 10); })
                .filter(function (id) { return id > 0; });
        }
        if (!ids.length) {
            ids = [notificationId];
        }

        var isListed = $item.length > 0;
        setKeepUnread(notificationId);
        markItemUnread(notificationId);
        syncCsrf();

        $.ajax({
            url: AppHelper.baseUrl + "index.php/notifications/set_notification_status_as_unread/" + notificationId,
            type: "POST",
            data: { ids: ids },
            success: function () {
                // Already read items are missing from the unread feed: bring the item back.
                if (!isListed) {
                    loadInbox(true);
                }
            }
        });
    }

    function ensureMarkUnreadControl($root) {
        var $toolbar = $root.find(".notification-panel-toolbar, .ticket-panel-view-toolbar, .task-panel-view-toolbar").first();
        if (!$toolbar.length || $toolbar.find(".js-notification-mark-unread").length) {
            return;
        }

        $toolbar.prepend(
            '<button type="button" class="btn btn-default btn-sm js-notification-mark-unread" title="Отметить как непрочитанное">Отметить как непрочитанное</button>'
        );
    }

    function initEmbeddedPanelContent() {
        if (typeof setSummernoteToAll === "function") {
            setSummernoteToAll(true);
        }

        if (typeof feather !== "undefined") {
            feather.replace();
        }

        var $copyBtn = $("#notification-detail-body .js-copy-entity-link");
        if ($copyBtn.length && typeof bootstrap !== "undefined" && bootstrap.Tooltip) {
            $copyBtn.each(function () {
                var existing = bootstrap.Tooltip.getInstance(this);
                if (existing) {
                    existing.dispose();
                }
                new bootstrap.Tooltip(this);
            });
        }

        if (typeof selectLastlySelectedTab === "function") {
            selectLastlySelectedTab("#notification-detail-body");
        }
    }

    function markNotificationReadOnServer(notificationId, taskId, ticketId) {
        notificationId = parseInt(notificationId, 10) || 0;
        taskId = parseInt(taskId, 10) || 0;
        ticketId = parseInt(ticketId, 10) || 0;

        var $item = notificationId
            ? $(".js-notification-inbox-item[data-id='" + notificationId + "']")
            : $();
        if (!$item.length && notificationId) {
            $item = $(".js-notification-inbox-item").filter(function () {
                var ids = String($(this).attr("data-ids") || "").split(",");
                return ids.indexOf(String(notificationId)) !== -1;
            }).first();
        }

        var ids = [];
        if ($item.length) {
            ids = String($item.attr("data-ids") || $item.attr("data-id") || "")
                .split(",")
                .map(function (id) { return parseInt(id, 10); })
                .filter(function (id) { return id > 0; });
            if (!taskId) {
                taskId = parseInt($item.attr("data-task-id"), 10) || 0;
            }
            if (!ticketId) {
                ticketId = parseInt($item.attr("data-ticket-id"), 10) || 0;
            }
        } else if (notificationId) {
            ids = [notificationId];
        }

        var data = {};
        if (taskId) {
            data.task_id = taskId;
        } else if (ticketId) {
            data.ticket_id = ticketId;
        } else if (ids.length) {
            data.ids = ids;
        } else {
            return;
        }

        $.ajax({
            url: AppHelper.baseUrl + "index.php/notifications/set_notification_status_as_read" + (notificationId && !taskId && !ticketId && ids.length <= 1 ? "/" + notificationId : ""),
            type: "POST",
            data: data
        });
    }

    function syncCsrf() {
        // Keep using the page-rendered CSRF hash; cookie is HttpOnly and must not overwrite it.
        if (AppHelper.csrfTokenName && AppHelper.csrfHash) {
            var data = {};
            data[AppHelper.csrfTokenName] = AppHelper.csrfHash;
            $.ajaxSetup({ data: data });
        }
    }

    function responseLooksLikeAppShell(html) {
        if (typeof html !== "string" || !html) {
            return false;
        }

        // Valid embedded panels — never treat as a full app shell
        if (/task-panel-view|ticket-panel-view|notification-panel-view/.test(html)) {
            return false;
        }

        var head = html.slice(0, 800).toLowerCase();
        return head.indexOf("<!doctype html") !== -1
            || /<html[\s>]/i.test(head)
            || head.indexOf("left-menu-toggle-mask") !== -1;
    }

    function showPanelLoadError(notificationId) {
        getDetailBody().html(
            '<div class="notification-panel-placeholder">' +
                'Не удалось загрузить уведомление. ' +
                '<button type="button" class="btn btn-default btn-sm js-notification-panel-retry" data-id="' + notificationId + '">Повторить</button>' +
            '</div>'
        );
    }

    function renderPanelHtml(response) {
        if (responseLooksLikeAppShell(response)) {
            showPanelLoadError(activeNotificationId);
            return false;
        }
        getDetailBody().html(response);
        ensureMarkUnreadControl(getDetailBody());
        if (window.TicketSidePanel && typeof TicketSidePanel.initAsideActionsDropdown === "function") {
            TicketSidePanel.initAsideActionsDropdown(getDetailBody());
        }
        if (typeof feather !== "undefined") {
            feather.replace();
        }
        return true;
    }

    function openNotification(notificationId, ticketId, taskId, isRetry, markRead) {
        notificationId = parseInt(notificationId, 10);
        ticketId = parseInt(ticketId, 10) || 0;
        taskId = parseInt(taskId, 10) || 0;
        isRetry = !!isRetry;
        if (typeof markRead === "undefined") {
            markRead = true;
        }
        markRead = !!markRead;

        if (!notificationId) {
            return;
        }

        if (!isRetry && activeNotificationId === notificationId && getDetailBody().children().length && !getDetailBody().find(".notification-panel-placeholder, .notification-side-panel-loading").length) {
            setActiveItem(notificationId);
            setPanelState(true);
            if (markRead && findInboxItem(notificationId).hasClass("is-unread")) {
                setKeepUnread(null);
                markItemRead(notificationId);
                markNotificationReadOnServer(notificationId, taskId, ticketId);
            }
            return;
        }

        activeNotificationId = notificationId;
        setActiveItem(notificationId);
        setPanelState(true);
        updateNotificationUrl(notificationId);
        showPanelLoading();
        syncCsrf();
        if (markRead) {
            setKeepUnread(null);
            markItemRead(notificationId);
            markNotificationReadOnServer(notificationId, taskId, ticketId);
        }

        if (panelXhr && panelXhr.readyState !== 4) {
            panelXhr.abort();
        }

        var onPanelError = function (status) {
            if (status === "abort") {
                return;
            }
            if (!isRetry) {
                syncCsrf();
                setTimeout(function () {
                    openNotification(notificationId, ticketId, taskId, true, markRead);
                }, 400);
                return;
            }
            if (ticketId || taskId) {
                loadNotificationPanel(notificationId, false, true, markRead);
                return;
            }
            showPanelLoadError(notificationId);
        };

        if (ticketId) {
            panelXhr = $.ajax({
                url: AppHelper.baseUrl + "index.php/tickets/view",
                type: "POST",
                data: {
                    id: ticketId,
                    view_type: "panel_view"
                },
                success: function (response) {
                    if (!renderPanelHtml(response)) {
                        return;
                    }
                    initEmbeddedPanelContent();
                },
                error: function (_, status) {
                    onPanelError(status);
                }
            });
            return;
        }

        if (taskId) {
            panelXhr = $.ajax({
                url: AppHelper.baseUrl + "index.php/tasks/view",
                type: "POST",
                data: {
                    id: taskId,
                    view_type: "panel_view"
                },
                success: function (response) {
                    if (!renderPanelHtml(response)) {
                        return;
                    }
                    initEmbeddedPanelContent();
                },
                error: function (_, status) {
                    onPanelError(status);
                }
            });
            return;
        }

        loadNotificationPanel(notificationId, true, isRetry, markRead);
    }

    function loadNotificationPanel(notificationId, allowUpgrade, isRetry, markRead) {
        if (typeof allowUpgrade === "undefined") {
            allowUpgrade = true;
        }
        isRetry = !!isRetry;
        if (typeof markRead === "undefined") {
            markRead = true;
        }
        markRead = !!markRead;
        syncCsrf();

        panelXhr = $.ajax({
            url: window.notificationPanelUrl || (AppHelper.baseUrl + "index.php/notifications/view_panel"),
            type: "POST",
            data: { id: notificationId, mark_read: markRead ? 1 : 0 },
            success: function (response) {
                if (responseLooksLikeAppShell(response)) {
                    showPanelLoadError(notificationId);
                    return;
                }

                var $parsed = $("<div>").html(response);
                var $view = $parsed.find(".notification-panel-view").first();
                var taskId = parseInt($view.attr("data-task-id"), 10) || 0;
                var ticketId = parseInt($view.attr("data-ticket-id"), 10) || 0;

                // Prefer full task/ticket panel when notification points to one
                if (allowUpgrade && (taskId || ticketId)) {
                    activeNotificationId = null;
                    openNotification(notificationId, ticketId, taskId, isRetry, markRead);
                    return;
                }

                getDetailBody().html(response);
                ensureMarkUnreadControl(getDetailBody());
                if (typeof feather !== "undefined") {
                    feather.replace();
                }
            },
            error: function (_, status) {
                if (status === "abort") {
                    return;
                }
                if (!isRetry) {
                    syncCsrf();
                    setTimeout(function () {
                        loadNotificationPanel(notificationId, allowUpgrade, true, markRead);
                    }, 400);
                    return;
                }
                showPanelLoadError(notificationId);
            }
        });
    }

    function closeNotificationPanel() {
        activeNotificationId = null;

        if (panelXhr && panelXhr.readyState !== 4) {
            panelXhr.abort();
        }

        setPanelState(false);
        getDetailBody().html('<div class="notification-panel-placeholder">Выберите событие из списка</div>');
        setActiveItem(null);
        updateNotificationUrl(null);
    }

    function bindEvents() {
        $(document).on("click", ".js-notification-inbox-item", function (event) {
            if ($(event.target).closest("a").length) {
                return;
            }
            event.preventDefault();
            openNotification($(this).attr("data-id"), $(this).attr("data-ticket-id"), $(this).attr("data-task-id"));
        });

        $(document).on("keydown", ".js-notification-inbox-item", function (event) {
            if (event.key !== "Enter" && event.key !== " ") {
                return;
            }
            if ($(event.target).closest("a").length) {
                return;
            }
            event.preventDefault();
            openNotification($(this).attr("data-id"), $(this).attr("data-ticket-id"), $(this).attr("data-task-id"));
        });

        $(document).on("click", ".notifications-inbox-preview-link", function (event) {
            event.stopPropagation();
        });

        $(document).on("click", ".js-notifications-load-more", function () {
            loadInbox(false);
        });

        $(document).on("click", ".notifications-list-page .js-notification-panel-close, .notifications-list-page .js-ticket-panel-close, .notifications-list-page .js-task-panel-close", function () {
            closeNotificationPanel();
        });

        $(document).on("click", ".notifications-list-page .js-notification-panel-retry", function (event) {
            event.preventDefault();
            event.stopPropagation();
            var notificationId = $(this).attr("data-id") || activeNotificationId;
            var $item = $(".js-notification-inbox-item[data-id='" + notificationId + "']");
            if (!$item.length) {
                $item = $(".js-notification-inbox-item.is-active").first();
            }
            openNotification(
                notificationId || $item.attr("data-id"),
                $item.attr("data-ticket-id"),
                $item.attr("data-task-id"),
                true
            );
        });

        $(document).on("click", ".notifications-list-page .js-notification-mark-unread", function (event) {
            event.preventDefault();
            event.stopPropagation();

            var notificationId = activeNotificationId;
            if (!notificationId) {
                notificationId = $(this).closest("[data-notification-id]").attr("data-notification-id");
            }

            setNotificationUnread(notificationId);
        });

        $(document).on("click", ".js-copy-entity-link", function (event) {
            event.preventDefault();
            event.stopPropagation();

            var $btn = $(this);
            var url = String($btn.attr("data-url") || "").trim();
            var copyLabel = String($btn.attr("data-copy-label") || $btn.attr("title") || "Копировать ссылку").trim();
            var copiedLabel = String($btn.attr("data-copied-label") || "Ссылка скопирована!").trim();
            if (!url) {
                return;
            }
            if (url.indexOf("http") !== 0) {
                url = window.location.origin + (url.charAt(0) === "/" ? url : "/" + url);
            }

            function onCopied() {
                var tip = (typeof bootstrap !== "undefined" && bootstrap.Tooltip)
                    ? bootstrap.Tooltip.getInstance($btn[0])
                    : null;
                $btn.attr("data-bs-original-title", copiedLabel);
                $btn.attr("title", copiedLabel);
                if (tip) {
                    tip.setContent({ ".tooltip-inner": copiedLabel });
                    tip.show();
                }
                if (typeof appAlert !== "undefined") {
                    appAlert.success(copiedLabel, { duration: 2000 });
                }
                setTimeout(function () {
                    $btn.attr("data-bs-original-title", copyLabel);
                    $btn.attr("title", copyLabel);
                    if (tip) {
                        tip.setContent({ ".tooltip-inner": copyLabel });
                        tip.hide();
                    }
                }, 1500);
            }

            function fallbackCopy(text) {
                var ta = document.createElement("textarea");
                ta.value = text;
                ta.setAttribute("readonly", "");
                ta.style.position = "fixed";
                ta.style.left = "-9999px";
                document.body.appendChild(ta);
                ta.select();
                try {
                    document.execCommand("copy");
                    onCopied();
                } catch (err) {
                    if (typeof appAlert !== "undefined") {
                        appAlert.error("Не удалось скопировать");
                    }
                }
                document.body.removeChild(ta);
            }

            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(onCopied).catch(function () {
                    fallbackCopy(url);
                });
            } else {
                fallbackCopy(url);
            }
        });

        $(document).on("click", ".notifications-list-page .js-mark-all-notifications-read", function (event) {
            event.preventDefault();

            var url = $(this).attr("data-action-url");
            var $modal = $("#confirmationModal");
            if (!$modal.length) {
                return;
            }

            var $confirm = $("#confirmDeleteButton");
            var originalTitle = $("#confirmationModalTitle").html();
            var originalContent = $("#confirmationModalContent .container-fluid").html();
            var originalConfirmHtml = $confirm.html();
            var originalConfirmClass = $confirm.attr("class");

            $("#confirmationModalTitle").text("Отметить все как прочтенное?");
            $("#confirmationModalContent .container-fluid").text("Все непрочитанные события хроники будут отмечены как прочитанные.");
            $confirm
                .html('<i data-feather="check-circle" class="icon-16"></i> Подтвердить')
                .removeClass("btn-danger")
                .addClass("btn-primary")
                .off("click.markAllRead")
                .on("click.markAllRead", function () {
                    appLoader.show();
                    $.ajax({
                        url: url,
                        type: "POST",
                        dataType: "json",
                        success: function (result) {
                            appLoader.hide();
                            if (result && result.success) {
                                if (window.NotificationInbox) {
                                    window.NotificationInbox.close();
                                    window.NotificationInbox.reload();
                                } else {
                                    location.reload();
                                }
                                if (result.message && typeof appAlert !== "undefined") {
                                    appAlert.success(result.message, { duration: 3000 });
                                }
                            } else if (typeof appAlert !== "undefined") {
                                appAlert.error((result && result.message) || "Не удалось отметить уведомления");
                            }
                        },
                        error: function () {
                            appLoader.hide();
                            if (typeof appAlert !== "undefined") {
                                appAlert.error("Не удалось отметить уведомления");
                            }
                        }
                    });
                });

            if (typeof feather !== "undefined") {
                feather.replace();
            }

            $modal.off("hidden.bs.modal.markAllRead").on("hidden.bs.modal.markAllRead", function () {
                $("#confirmationModalTitle").html(originalTitle);
                $("#confirmationModalContent .container-fluid").html(originalContent);
                $confirm.attr("class", originalConfirmClass).html(originalConfirmHtml).off("click.markAllRead");
                $modal.off("hidden.bs.modal.markAllRead");
            });

            $modal.modal("show");
        });

        $(".notifications-inbox-status-tabs").on("click", "button[data-tab]", function () {
            var tab = $(this).attr("data-tab");
            if (tab === state.tab) {
                return;
            }

            state.tab = tab;
            $(".notifications-inbox-status-tabs button").removeClass("is-active");
            $(this).addClass("is-active");
            closeNotificationPanel();
            loadInbox(true);
        });

        $(document).on("input", "#notifications-inbox-search", function () {
            var value = $(this).val();
            clearTimeout(searchTimer);
            searchTimer = setTimeout(function () {
                state.search = $.trim(value);
                closeNotificationPanel();
                loadInbox(true);
            }, 350);
        });

        getListEl().on("scroll", function () {
            var el = this;
            if (!state.hasMore || state.loading) {
                return;
            }

            if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
                loadInbox(false);
            }
        });

        $(document).on("keydown", function (event) {
            if (event.key !== "Escape" || !activeNotificationId) {
                return;
            }
            // Let image lightbox / modals handle Esc first (Magnific uses keyup)
            if ($(".mfp-ready, .mfp-wrap, .app-modal").length) {
                return;
            }
            if ($.magnificPopup && $.magnificPopup.instance && $.magnificPopup.instance.isOpen) {
                return;
            }
            if ($(".modal.show").length) {
                return;
            }
            closeNotificationPanel();
        });

        // Pasted screenshots without <a> (legacy / preview=false) — open Magnific on img click
        $(document).on("click", ".notifications-list-page .timeline-images:not(.app-modal-view) img.pasted-image", function (event) {
            if ($(this).closest("a").length) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();

            if (typeof $.magnificPopup !== "object" || typeof $.magnificPopup.open !== "function") {
                return;
            }

            var $imgs = $(this).closest(".notification-panel-description, .notification-panel-body, .comment, .mb-5, #notification-detail-body")
                .find(".timeline-images:not(.app-modal-view) img.pasted-image");
            if (!$imgs.length) {
                $imgs = $(this);
            }

            var items = [];
            var index = 0;
            var clickedSrc = $(this).attr("src");
            $imgs.each(function (i) {
                var src = $(this).attr("src");
                if (!src) {
                    return;
                }
                if (src === clickedSrc) {
                    index = items.length;
                }
                items.push({
                    src: src,
                    title: $(this).attr("alt") || ""
                });
            });

            if (!items.length) {
                return;
            }

            $.magnificPopup.open({
                items: items,
                type: "image",
                index: index,
                closeOnContentClick: false,
                closeBtnInside: false,
                mainClass: "mfp-with-zoom mfp-img-mobile",
                gallery: { enabled: items.length > 1 }
            });
        });
    }

    function openFromUrl() {
        var params = new URLSearchParams(window.location.search);
        var notificationId = params.get("notification");

        if (!notificationId) {
            return;
        }

        // Keep the visible tab. Switching to "all" without reloading left the next
        // list request on the wrong tab and showed the oldest read notifications.

        var tryOpen = function () {
            var $item = findInboxItem(notificationId);
            openNotification(
                notificationId,
                $item.attr("data-ticket-id"),
                $item.attr("data-task-id"),
                false,
                !isKeptUnread(notificationId)
            );
        };

        // Open after the list is loaded, otherwise the "read" request races with it.
        var attempts = 0;
        var timer = setInterval(function () {
            attempts += 1;
            if (!state.loading || attempts > 40) {
                clearInterval(timer);
                tryOpen();
            }
        }, 100);
    }

    $(function () {
        if (!$(".notifications-list-page").length) {
            return;
        }

        bindEvents();
        loadInbox(true);
        openFromUrl();
    });

    window.NotificationInbox = {
        reload: function () {
            loadInbox(true);
        },
        open: openNotification,
        close: closeNotificationPanel
    };
})(jQuery);
