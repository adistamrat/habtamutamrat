/* ================= SITE SETTINGS (edit these two lines) ================= */
// Replace with the hospital's real numbers: international format, digits only after "+" / no "+" for WhatsApp.
const SITE = { phone: '+251912243888', whatsapp: '251912243888' };

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const startAuto = (fn) => (!prefersReducedMotion ? setInterval(fn, 5000) : null);

/* ================= MOBILE NAVIGATION ================= */
const hamburger = document.querySelector('.hamburger');
const navLinks = document.querySelector('.nav-links');

if (hamburger && navLinks) {
    hamburger.setAttribute('role', 'button');
    hamburger.setAttribute('tabindex', '0');
    hamburger.setAttribute('aria-label', 'Open navigation menu');
    hamburger.setAttribute('aria-expanded', 'false');

    const setMenu = (open) => {
        navLinks.classList.toggle('active', open);
        hamburger.setAttribute('aria-expanded', String(open));
        hamburger.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
    };

    hamburger.addEventListener('click', () => setMenu(!navLinks.classList.contains('active')));
    hamburger.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMenu(!navLinks.classList.contains('active')); }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
    navLinks.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setMenu(false)));
}

/* ================= MOBILE ACTION BAR (Call / WhatsApp / Book) ================= */
(function addMobileActionBar() {
    if (document.querySelector('.mobile-action-bar')) return;
    const bar = document.createElement('div');
    bar.className = 'mobile-action-bar';
    bar.setAttribute('aria-label', 'Quick actions');
    const wa = 'https://wa.me/' + SITE.whatsapp + '?text=' + encodeURIComponent("Hello, I'd like to ask about an appointment.");
    bar.innerHTML =
        '<a class="mab-call" href="tel:' + SITE.phone + '"><i class="fa-solid fa-phone"></i> Call</a>' +
        '<a class="mab-wa" href="' + wa + '" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>' +
        '<a class="mab-book" href="appointment.html"><i class="fa-regular fa-calendar-check"></i> Book</a>';
    document.body.appendChild(bar);
})();

/* ================= DOM ELEMENT DECLARATIONS & SELECTIONS ================= */
// Declared at the top so arrow handlers can access them safely without throwing errors
const serviceCards = document.querySelectorAll('.service-card');
let serviceIndex = 0;

const aboutCards = document.querySelectorAll('.about-card');
let aboutIndex = 0;

/* ================= SERVICES AUTO CAROUSEL ================= */
function showNextService() {
    const current = serviceCards[serviceIndex];
    if (current) {
        current.classList.remove('active');
        current.classList.add('exit');
        setTimeout(() => {
            current.classList.remove('exit');
        }, 1200);
    }

    serviceIndex = (serviceIndex + 1) % serviceCards.length;

    const next = serviceCards[serviceIndex];
    if (next) next.classList.add('active');
}

let serviceInterval = serviceCards.length > 1 ? startAuto(showNextService) : null;


/* ================= SERVICES 3D TILT EFFECT ================= */
const scene = document.querySelector('.services-scene');

if (scene) {
    scene.addEventListener('mousemove', (e) => {
        const activeCard = document.querySelector('.service-card.active');
        if (!activeCard) return;

        const rect = scene.getBoundingClientRect();

        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;

        const rotateY = x * 12;
        const rotateX = -y * 12;

        activeCard.style.transform = `translateX(0) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    });

    scene.addEventListener('mouseleave', () => {
        const activeCard = document.querySelector('.service-card.active');
        if (!activeCard) return;
        activeCard.style.transform = `translateX(0) rotateX(0deg) rotateY(0deg)`;
    });
}


/* ================= MOBILE SWIPE SUPPORT ================= */
let touchStartX = 0;
let touchEndX = 0;
const swipeThreshold = 60; // minimum distance to trigger swipe

if (scene) {
    scene.addEventListener('touchstart', (e) => {
        touchStartX = e.changedTouches[0].screenX;
    }, { passive: true });

    scene.addEventListener('touchend', (e) => {
        touchEndX = e.changedTouches[0].screenX;
        handleSwipe();
    }, { passive: true });
}

function handleSwipe() {
    const diff = touchStartX - touchEndX;
    if (Math.abs(diff) < swipeThreshold) return;

    const current = serviceCards[serviceIndex];
    if (current) {
        current.classList.remove('active');
        current.classList.add('exit');
        setTimeout(() => {
            current.classList.remove('exit');
        }, 1200);
    }

    if (diff > 0) {
        // Swipe LEFT → next
        serviceIndex = (serviceIndex + 1) % serviceCards.length;
    } else {
        // Swipe RIGHT → previous
        serviceIndex = (serviceIndex - 1 + serviceCards.length) % serviceCards.length;
    }

    const next = serviceCards[serviceIndex];
    if (next) next.classList.add('active');
}


/* ================= 3D PHOTO CAROUSEL ================= */
const carousel = document.getElementById("carousel");
if (carousel) {
    const images = []; // gallery photos: add real, authorized hospital photos here
    const count = images.length;
    const radius = 550;

    images.forEach((src, i) => {
        const img = document.createElement("img");
        img.src = src;
        img.alt = "Dr. Habtamu Hospital gallery photo";
        img.loading = "lazy";
        img.decoding = "async";
        const angle = (360 / count) * i;
        img.style.transform = `translate(-50%, -50%) rotateY(${angle}deg) translateZ(${radius}px)`;
        carousel.appendChild(img);
    });
}


/* ================= INTERSECTION OBSERVER FOR CARDS ================= */
const cards = document.querySelectorAll('.card');
if (cards.length > 0) {
    const cardObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('slide-visible');
            }
        });
    }, { threshold: 0.2 });

    cards.forEach(card => cardObserver.observe(card));
}


/* ================= TYPEWRITER HERO ANIMATION ================= */
const slides = document.querySelectorAll('.hero-slide');
let currentSlideIndex = 0;

const delay = ms => new Promise(res => setTimeout(res, ms));

async function typeWriter(el, text, speed = 42) {
    el.textContent = '';
    el.classList.add('typing');
    for (let i = 0; i <= text.length; i++) {
        el.textContent = text.slice(0, i);
        await delay(speed);
    }
    el.classList.remove('typing');
}

async function backspaceWriter(el, speed = 28) {
    el.classList.add('typing');
    const text = el.textContent;
    for (let i = text.length; i >= 0; i--) {
        el.textContent = text.slice(0, i);
        await delay(speed);
    }
    el.classList.remove('typing');
}

async function runSlide(slide) {
    if (!slide) return;
    const h1 = slide.querySelector('h1');
    const p = slide.querySelector('p');
    if (!h1 || !p) return;

    const fullText = p.dataset.text || p.textContent;
    if (!p.dataset.text) p.dataset.text = fullText;

    slide.classList.add('active');

    // 1. H1 slides in
    h1.style.transition = 'none';
    h1.style.transform = 'translateX(140px)';
    h1.style.opacity = '0';
    h1.offsetHeight; // force repaint
    h1.style.transition = 'all 900ms cubic-bezier(0.25, 0.46, 0.45, 0.94)';
    h1.style.transform = 'translateX(0)';
    h1.style.opacity = '1';

    // 2. Typewriter on paragraph
    await typeWriter(p, fullText);

    await delay(2650);   // pause to read text

    // 3. Backspace on paragraph
    await backspaceWriter(p);

    // 4. H1 slides out
    h1.style.transition = 'all 920ms cubic-bezier(0.55, 0.085, 0.68, 0.53)';
    h1.style.transform = 'translateX(-160px)';
    h1.style.opacity = '0';

    await delay(1000);

    // Reset layout context for upcoming card step
    slide.classList.remove('active');
    p.textContent = '';
}

async function heroCycle() {
    if (slides.length === 0) return;
    while (true) {
        await runSlide(slides[currentSlideIndex]);
        currentSlideIndex = (currentSlideIndex + 1) % slides.length;
        await delay(650);
    }
}


/* ================= SERVICES MANUAL ARROW CONTROLS ================= */
const prevBtn = document.getElementById('servicePrev');
const nextBtn = document.getElementById('serviceNext');

function goToService(index) {
    const current = serviceCards[serviceIndex];
    if (current) {
        current.classList.remove('active');
        current.classList.add('exit');
        setTimeout(() => {
            current.classList.remove('exit');
        }, 1200);
    }

    serviceIndex = (index + serviceCards.length) % serviceCards.length;

    const next = serviceCards[serviceIndex];
    if (next) next.classList.add('active');
}

if (nextBtn) {
    nextBtn.addEventListener('click', () => {
        clearInterval(serviceInterval); // stop auto-cycling when manually navigating
        goToService(serviceIndex + 1);
        serviceInterval = serviceCards.length > 1 ? startAuto(showNextService) : null;
    });
}

if (prevBtn) {
    prevBtn.addEventListener('click', () => {
        clearInterval(serviceInterval);
        goToService(serviceIndex - 1);
        serviceInterval = serviceCards.length > 1 ? startAuto(showNextService) : null;
    });
}


/* ================= ABOUT MANUAL ARROW CONTROLS ================= */
const frontBtn = document.getElementById('aboutfront');
const backBtn = document.getElementById('aboutback');

function goToAbout(index) {
    const current = aboutCards[aboutIndex];
    if (current) {
        current.classList.remove('active');
        current.classList.add('exit');
        setTimeout(() => {
            current.classList.remove('exit');
        }, 1200);
    }

    aboutIndex = (index + aboutCards.length) % aboutCards.length;

    const next = aboutCards[aboutIndex];
    if (next) next.classList.add('active');
}

if (frontBtn) {
    frontBtn.addEventListener('click', () => {
        clearInterval(aboutInterval);
        goToAbout(aboutIndex + 1);
        aboutInterval = aboutCards.length > 1 ? startAuto(showNextAbout) : null;
    });
}

if (backBtn) {
    backBtn.addEventListener('click', () => {
        clearInterval(aboutInterval);
        goToAbout(aboutIndex - 1);
        aboutInterval = aboutCards.length > 1 ? startAuto(showNextAbout) : null;
    });
}


/* ================= ABOUT AUTO CAROUSEL ================= */
function showNextAbout() {
    const current = aboutCards[aboutIndex];
    if (current) {
        current.classList.remove('active');
        current.classList.add('exit');
        setTimeout(() => {
            current.classList.remove('exit');
        }, 1200);
    }

    aboutIndex = (aboutIndex + 1) % aboutCards.length;

    const next = aboutCards[aboutIndex];
    if (next) next.classList.add('active');
}

let aboutInterval = aboutCards.length > 1 ? startAuto(showNextAbout) : null;


/* ================= ABOUT 3D TILT EFFECT ================= */
const scenee = document.querySelector('.about-scene');

if (scenee) {
    scenee.addEventListener('mousemove', (e) => {
        const activeCard = document.querySelector('.about-card.active');
        if (!activeCard) return;

        // FIXED: Now correctly references scenee instead of scene
        const rect = scenee.getBoundingClientRect(); 

        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;

        const rotateY = x * 12;
        const rotateX = -y * 12;

        activeCard.style.transform = `translateX(0) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    });

    scenee.addEventListener('mouseleave', () => {
        const activeCard = document.querySelector('.about-card.active');
        if (!activeCard) return;
        activeCard.style.transform = `translateX(0) rotateX(0deg) rotateY(0deg)`;
    });
}


/* ================= NAVBAR GLOBAL SCROLL STYLING ================= */
// The old version forced a black navbar behind dark links (unreadable on the light pages).
// Now it only toggles a class, so each page's own colours stay intact.
window.addEventListener('scroll', () => {
    const nav = document.querySelector('.navbar');
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 50);
}, { passive: true });


/* ================= SITE INITIALIZATION & PRELOADER ================= */
window.addEventListener('load', () => {
    const loader = document.getElementById('preloader');
    if (loader) {
        loader.style.opacity = "0";
        setTimeout(() => loader.remove(), 500);
    }
    if (prefersReducedMotion) {
        // Keep the hero text static and readable instead of typing it out.
        if (slides.length) slides[0].classList.add('active');
    } else {
        setTimeout(heroCycle, 600);
    }
});