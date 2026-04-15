document.addEventListener('DOMContentLoaded', () => {
    // --- Navbar Scroll Effect ---
    const navbar = document.getElementById('navbar');

    window.addEventListener('scroll', () => {
        if (window.scrollY > 50) {
            navbar.classList.add('scrolled');
        } else {
            navbar.classList.remove('scrolled');
        }
    });

    // --- 3D Interactive Card Tilt Effect ---
    const cards = document.querySelectorAll('.3d-card');

    cards.forEach(card => {
        card.addEventListener('mousemove', handleMouseMove);
        card.addEventListener('mouseleave', handleMouseLeave);
        card.addEventListener('mouseenter', handleMouseEnter);
    });

    function handleMouseMove(e) {
        const card = this;
        const cardRect = card.getBoundingClientRect();

        // Calculate mouse position relative to card center (-0.5 to 0.5)
        const x = (e.clientX - cardRect.left) / cardRect.width - 0.5;
        const y = (e.clientY - cardRect.top) / cardRect.height - 0.5;

        // Adjust these values to increase/decrease tilt intensity
        const rotateY = x * 30; // Max rotation 15deg left/right
        const rotateX = y * -30; // Max rotation 15deg up/down, inverted so mouse moving up tilts card up

        card.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(1.05, 1.05, 1.05)`;
    }

    function handleMouseEnter(e) {
        const card = this;
        // Remove the transition while hovering for immediate response
        card.style.transition = 'none';
    }

    function handleMouseLeave(e) {
        const card = this;
        // Restore transition for smooth return to normal
        card.style.transition = 'transform 0.5s ease, box-shadow 0.5s ease';
        // Reset transform
        card.style.transform = `perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)`;
    }

    // --- Smooth Scrolling for Anchor Links ---
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function (e) {
            e.preventDefault();

            const targetId = this.getAttribute('href').substring(1);
            const targetElement = document.getElementById(targetId);

            if(targetElement) {
                window.scrollTo({
                    top: targetElement.offsetTop - 70, // Adjust for navbar height
                    behavior: 'smooth'
                });
            }
        });
    });
});
