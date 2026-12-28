/*!
 * Start Bootstrap - Creative Bootstrap Theme (http://startbootstrap.com)
 * Code licensed under the Apache License v2.0.
 * For details, see http://www.apache.org/licenses/LICENSE-2.0.
 */

(function($) {
    "use strict"; // Start of use strict

    // jQuery for page scrolling feature - requires jQuery Easing plugin
    $('a.page-scroll').bind('click', function(event) {
        var $anchor = $(this);
        $('html, body').stop().animate({
            scrollTop: ($($anchor.attr('href')).offset().top - 50)
        }, 1250, 'easeInOutExpo');
        event.preventDefault();
    });

    // Highlight the top nav as scrolling occurs
    $('body').scrollspy({
        target: '.navbar-fixed-top',
        offset: 51
    })

    // Closes the Responsive Menu on Menu Item Click
    $('.navbar-collapse ul li a').click(function() {
        $('.navbar-toggle:visible').click();
    });

    // Nav dropdowns open on hover. Each menu has its own close timer, and
    // opening one closes the others so Workshops and Explore never overlap.
    $('.nav-dropdown').hover(
        function() {
            var $self = $(this);
            clearTimeout($self.data('dropdownTimeout'));
            $('.nav-dropdown').not($self).each(function() {
                var $other = $(this);
                clearTimeout($other.data('dropdownTimeout'));
                $other.removeClass('open');
            });
            $self.addClass('open');
        },
        function() {
            var $self = $(this);
            $self.data('dropdownTimeout', setTimeout(function() {
                $self.removeClass('open');
            }, 150));
        }
    );

    // Fit Text Plugin for Main Header
    // These titles use responsive CSS instead of FitText's 35px minimum.
    $("h1").not(".home-room-hero__title, .workshop-session-title, .privacy-page__card h1").fitText(
        1.2, {
            minFontSize: '35px',
            maxFontSize: '65px'
        }
    );

    // Offset for Main Navigation
    $('#mainNav').affix({
        offset: {
            top: 100
        }
    })

    // Initialize WOW.js Scrolling Animations
    new WOW().init();

})(jQuery); // End of use strict
